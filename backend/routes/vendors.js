const express = require('express');
const router = express.Router();
const Vendor = require('../models/Vendor');
const WorkflowExecution = require('../models/WorkflowExecution');
const { upload } = require('../middleware/upload');
const { runVendorWorkflow, initSteps, workflowEmitter } = require('../services/workflowService');
const { maskAccountNumber, hashAccountNumber } = require('../services/identifierValidationService');

function sanitizeVendorForClient(vendorDoc) {
  if (!vendorDoc) return null;
  const obj = typeof vendorDoc.toObject === 'function' ? vendorDoc.toObject() : { ...vendorDoc };
  const masked = obj.maskedAccountNumber || maskAccountNumber(obj.accountNumber);
  obj.maskedAccountNumber = masked;
  obj.accountNumber = masked;
  delete obj.accountNumberHash;
  return obj;
}

// POST /api/vendors/submit
router.post('/submit', (req, res) => {
  upload(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'File upload error'
      });
    }

    try {
      const body = req.body;
      const files = req.files || {};

      const rawAccountNumber = String(body.accountNumber || '').trim();
      const vendorData = {
        companyName: body.companyName,
        country: body.country,
        companyEmail: body.companyEmail,
        contactPerson: body.contactPerson,
        phoneNumber: body.phoneNumber,
        companyRegistrationNumber: (body.companyRegistrationNumber || '').trim().toUpperCase(),
        taxRegistrationNumber: (body.taxRegistrationNumber || '').trim().toUpperCase(),
        taxRegistrationType: body.taxRegistrationType,
        bankAccountHolderName: body.bankAccountHolderName,
        bankName: body.bankName,
        accountNumber: rawAccountNumber,
        maskedAccountNumber: maskAccountNumber(rawAccountNumber),
        accountNumberHash: hashAccountNumber(rawAccountNumber),
        ifscCode: (body.ifscCode || '').trim().toUpperCase()
      };

      const documents = {};
      const docFields = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];
      for (const field of docFields) {
        if (files[field] && files[field].length > 0) {
          const f = files[field][0];
          documents[field] = {
            filename: f.filename,
            originalName: f.originalname,
            path: f.path,
            mimeType: f.mimetype,
            fileSize: f.size,
            extractedText: null,
            extractionSuccess: null,
            extractionError: null
          };
        } else {
          documents[field] = null;
        }
      }

      const vendor = new Vendor({
        ...vendorData,
        documents,
        status: 'PENDING',
        manualReviewRequired: false,
        auditTrail: [
          {
            action: 'APPLICATION_SUBMITTED',
            actor: body.contactPerson || body.companyEmail || 'Vendor',
            previousStatus: null,
            newStatus: 'PENDING',
            notes: `Vendor application submitted with ${Object.values(documents).filter(Boolean).length} of 3 PDF documents.`,
            timestamp: new Date()
          }
        ]
      });
      await vendor.save();

      const workflowExecution = new WorkflowExecution({
        vendorId: vendor._id,
        runNumber: 1,
        triggerType: 'INITIAL_SUBMISSION',
        steps: initSteps(),
        overallStatus: 'RUNNING'
      });
      await workflowExecution.save();

      const runSync = req.query.sync === 'true';
      if (runSync) {
        await runVendorWorkflow(vendor, files, workflowExecution._id.toString());
        const updatedVendor = await Vendor.findById(vendor._id);
        return res.status(201).json({
          success: true,
          vendorId: vendor._id,
          applicationId: vendor.applicationId,
          workflowId: workflowExecution._id,
          message: 'Vendor submission processed.',
          status: updatedVendor ? updatedVendor.status : vendor.status
        });
      }

      // Async live execution so the frontend can immediately stream all 10 backend stages
      setImmediate(() => {
        runVendorWorkflow(vendor, files, workflowExecution._id.toString()).catch((workflowErr) => {
          console.error('Background workflow error:', workflowErr);
        });
      });

      return res.status(201).json({
        success: true,
        vendorId: vendor._id,
        applicationId: vendor.applicationId,
        workflowId: workflowExecution._id,
        message: 'Vendor application received; live verification workflow started.',
        status: 'PENDING'
      });
    } catch (error) {
      console.error('Submit vendor error:', error);
      return res.status(500).json({
        success: false,
        message: 'Internal server error while processing vendor submission.',
        error: error.message
      });
    }
  });
});

// GET /api/vendors
router.get('/', async (req, res) => {
  try {
    const { search, status, manualReview, page = 1, limit = 20 } = req.query;

    const query = {};

    if (search) {
      query.$or = [
        { companyName: { $regex: search, $options: 'i' } },
        { taxRegistrationNumber: { $regex: search, $options: 'i' } },
        { applicationId: { $regex: search, $options: 'i' } },
        { companyRegistrationNumber: { $regex: search, $options: 'i' } }
      ];
    }

    if (status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status.toUpperCase())) {
      query.status = status.toUpperCase();
    }

    if (manualReview === 'true') {
      query.manualReviewRequired = true;
    }

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
    const skip = (pageNum - 1) * limitNum;

    const [vendors, total] = await Promise.all([
      Vendor.find(query)
        .sort({ submittedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Vendor.countDocuments(query)
    ]);

    return res.json({
      vendors: vendors.map(sanitizeVendorForClient),
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum)
    });
  } catch (error) {
    console.error('List vendors error:', error);
    return res.status(500).json({ message: 'Error fetching vendors', error: error.message });
  }
});

// GET /api/vendors/:id
router.get('/:id', async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.params.id).populate('duplicateOf', 'applicationId companyName taxRegistrationNumber status');
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    return res.json(sanitizeVendorForClient(vendor));
  } catch (error) {
    console.error('Get vendor error:', error);
    return res.status(500).json({ message: 'Error fetching vendor', error: error.message });
  }
});

// GET /api/vendors/:id/workflow (latest workflow run)
router.get('/:id/workflow', async (req, res) => {
  try {
    const workflow = await WorkflowExecution.findOne({ vendorId: req.params.id })
      .sort({ runNumber: -1, startedAt: -1 });

    if (!workflow) {
      return res.status(404).json({ message: 'No workflow execution found for this vendor' });
    }

    return res.json(workflow);
  } catch (error) {
    console.error('Get workflow error:', error);
    return res.status(500).json({ message: 'Error fetching workflow', error: error.message });
  }
});

// GET /api/vendors/:id/workflows (full run history)
router.get('/:id/workflows', async (req, res) => {
  try {
    const workflows = await WorkflowExecution.find({ vendorId: req.params.id })
      .sort({ runNumber: -1, startedAt: -1 })
      .lean();
    return res.json({ workflows });
  } catch (error) {
    console.error('Get workflow history error:', error);
    return res.status(500).json({ message: 'Error fetching workflow history', error: error.message });
  }
});

// GET /api/vendors/:id/workflow/stream (SSE live workflow execution stream)
router.get('/:id/workflow/stream', async (req, res) => {
  const vendorId = req.params.id;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (eventName, data) => {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const latest = await WorkflowExecution.findOne({ vendorId })
      .sort({ runNumber: -1, startedAt: -1 })
      .lean();

    if (latest) {
      sendEvent('workflow', latest);
      if (['COMPLETED', 'FAILED'].includes(latest.overallStatus)) {
        sendEvent('done', latest);
        return res.end();
      }
    }
  } catch (err) {
    sendEvent('error', { message: err.message });
  }

  const onUpdate = (payload) => sendEvent('workflow', payload);
  const onDone = (payload) => {
    sendEvent('done', payload);
    cleanup();
    res.end();
  };

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  const cleanup = () => {
    clearInterval(heartbeat);
    workflowEmitter.off(`workflow:${vendorId}`, onUpdate);
    workflowEmitter.off(`workflow:done:${vendorId}`, onDone);
  };

  workflowEmitter.on(`workflow:${vendorId}`, onUpdate);
  workflowEmitter.on(`workflow:done:${vendorId}`, onDone);

  req.on('close', cleanup);
});

// POST /api/vendors/:id/reverify (admin triggers verification workflow again)
router.post('/:id/reverify', async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }

    const latestRun = await WorkflowExecution.findOne({ vendorId: vendor._id })
      .sort({ runNumber: -1 })
      .select('runNumber')
      .lean();
    const nextRunNumber = (latestRun?.runNumber || 0) + 1;

    const actor = req.body?.actor || 'Admin';
    const previousStatus = vendor.status;

    vendor.status = 'PENDING';
    vendor.auditTrail = vendor.auditTrail || [];
    vendor.auditTrail.push({
      action: 'ADMIN_TRIGGERED_REVERIFICATION',
      actor,
      previousStatus,
      newStatus: 'PENDING',
      notes: req.body?.notes || `Verification workflow re-run #${nextRunNumber} initiated.`,
      timestamp: new Date()
    });
    await vendor.save();

    const workflowExecution = new WorkflowExecution({
      vendorId: vendor._id,
      runNumber: nextRunNumber,
      triggerType: 'ADMIN_RERUN',
      steps: initSteps(),
      overallStatus: 'RUNNING'
    });
    await workflowExecution.save();

    if (req.query.sync === 'true') {
      await runVendorWorkflow(vendor, {}, workflowExecution._id.toString());
      return res.json({ success: true, workflowId: workflowExecution._id, runNumber: nextRunNumber });
    }

    setImmediate(() => {
      runVendorWorkflow(vendor, {}, workflowExecution._id.toString()).catch((e) =>
        console.error('Reverify workflow error:', e)
      );
    });

    return res.json({
      success: true,
      workflowId: workflowExecution._id,
      runNumber: nextRunNumber,
      message: 'Re-verification workflow started.'
    });
  } catch (error) {
    console.error('Reverify error:', error);
    return res.status(500).json({ message: 'Error re-running verification', error: error.message });
  }
});

// POST /api/vendors/:id/resubmit-documents (upload replacement/additional documents & re-run)
router.post('/:id/resubmit-documents', (req, res) => {
  upload(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message || 'File upload error' });
    }

    try {
      const vendor = await Vendor.findById(req.params.id);
      if (!vendor) {
        return res.status(404).json({ message: 'Vendor not found' });
      }

      const files = req.files || {};
      const updatedFields = [];
      const docFields = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];

      for (const field of docFields) {
        if (files[field] && files[field].length > 0) {
          const f = files[field][0];
          vendor.documents = vendor.documents || {};
          vendor.documents[field] = {
            filename: f.filename,
            originalName: f.originalname,
            path: f.path,
            mimeType: f.mimetype,
            fileSize: f.size,
            extractedText: null,
            extractionSuccess: null,
            extractionError: null
          };
          updatedFields.push(field);
        }
      }

      if (updatedFields.length === 0) {
        return res.status(400).json({ success: false, message: 'Please attach at least one updated PDF document.' });
      }

      // Allow optional identifier updates on resubmission if explicitly provided
      if (req.body.taxRegistrationNumber) {
        vendor.taxRegistrationNumber = String(req.body.taxRegistrationNumber).trim().toUpperCase();
      }
      if (req.body.companyRegistrationNumber) {
        vendor.companyRegistrationNumber = String(req.body.companyRegistrationNumber).trim().toUpperCase();
      }
      if (req.body.ifscCode) {
        vendor.ifscCode = String(req.body.ifscCode).trim().toUpperCase();
      }

      const latestRun = await WorkflowExecution.findOne({ vendorId: vendor._id })
        .sort({ runNumber: -1 })
        .select('runNumber')
        .lean();
      const nextRunNumber = (latestRun?.runNumber || 0) + 1;

      const previousStatus = vendor.status;
      vendor.status = 'PENDING';
      vendor.communication = vendor.communication || {};
      vendor.communication.additionalInfoSubmittedAt = new Date();
      vendor.communication.additionalInfoRequested = false;

      vendor.auditTrail = vendor.auditTrail || [];
      vendor.auditTrail.push({
        action: 'ADDITIONAL_DOCUMENTS_SUBMITTED',
        actor: req.body?.actor || vendor.contactPerson || 'Vendor',
        previousStatus,
        newStatus: 'PENDING',
        notes: `Updated document(s) submitted: ${updatedFields.join(', ')}. Re-running verification pipeline (#${nextRunNumber}).`,
        timestamp: new Date(),
        metadata: { updatedFields, runNumber: nextRunNumber }
      });

      await vendor.save();

      const workflowExecution = new WorkflowExecution({
        vendorId: vendor._id,
        runNumber: nextRunNumber,
        triggerType: 'RESUBMISSION',
        steps: initSteps(),
        overallStatus: 'RUNNING'
      });
      await workflowExecution.save();

      if (req.query.sync === 'true') {
        await runVendorWorkflow(vendor, files, workflowExecution._id.toString());
        const updatedVendor = await Vendor.findById(vendor._id);
        return res.json({
          success: true,
          vendor: sanitizeVendorForClient(updatedVendor),
          workflowId: workflowExecution._id,
          runNumber: nextRunNumber
        });
      }

      setImmediate(() => {
        runVendorWorkflow(vendor, files, workflowExecution._id.toString()).catch((e) =>
          console.error('Resubmission workflow error:', e)
        );
      });

      return res.json({
        success: true,
        vendorId: vendor._id,
        workflowId: workflowExecution._id,
        runNumber: nextRunNumber,
        updatedFields,
        message: 'Updated documents uploaded; verification workflow re-started.'
      });
    } catch (error) {
      console.error('Resubmit documents error:', error);
      return res.status(500).json({ success: false, message: 'Error resubmitting documents', error: error.message });
    }
  });
});

// POST /api/vendors/:id/admin-action
router.post('/:id/admin-action', async (req, res) => {
  try {
    const { action, actor = 'Procurement Admin', notes = '' } = req.body || {};
    const allowedActions = ['APPROVE', 'REJECT', 'REQUEST_INFO', 'MANUAL_REVIEW'];

    if (!allowedActions.includes(action)) {
      return res.status(400).json({ message: `Invalid admin action. Must be one of: ${allowedActions.join(', ')}` });
    }

    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }

    const previousStatus = vendor.status;

    if (action === 'APPROVE') {
      vendor.status = 'APPROVED';
      vendor.manualReviewRequired = false;
      vendor.processedAt = new Date();
      vendor.decisionExplanation = notes
        ? `Manually approved by ${actor}: ${notes}`
        : `Manually approved by ${actor}.`;
    } else if (action === 'REJECT') {
      vendor.status = 'REJECTED';
      vendor.manualReviewRequired = false;
      vendor.processedAt = new Date();
      vendor.decisionExplanation = notes
        ? `Manually rejected by ${actor}: ${notes}`
        : `Manually rejected by ${actor}.`;
    } else if (action === 'REQUEST_INFO') {
      vendor.status = 'PENDING';
      vendor.manualReviewRequired = true;
      vendor.communication = vendor.communication || {};
      vendor.communication.additionalInfoRequested = true;
    } else if (action === 'MANUAL_REVIEW') {
      vendor.status = 'PENDING';
      vendor.manualReviewRequired = true;
    }

    vendor.auditTrail = vendor.auditTrail || [];
    vendor.auditTrail.push({
      action: `ADMIN_${action}`,
      actor,
      previousStatus,
      newStatus: vendor.status,
      notes: notes || `Admin executed ${action}`,
      timestamp: new Date()
    });

    await vendor.save();

    return res.json({
      success: true,
      vendor: sanitizeVendorForClient(vendor),
      message: `Action ${action} recorded successfully.`
    });
  } catch (error) {
    console.error('Admin action error:', error);
    return res.status(500).json({ message: 'Error applying admin action', error: error.message });
  }
});

// POST /api/vendors/:id/communication/send
router.post('/:id/communication/send', async (req, res) => {
  try {
    const { subject, body, sentBy = 'Procurement Admin' } = req.body || {};
    if (!subject || !body) {
      return res.status(400).json({ message: 'Both subject and body are required to send vendor communication.' });
    }

    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }

    vendor.communication = vendor.communication || {};
    vendor.communication.draftSubject = subject;
    vendor.communication.draftMessage = body;
    vendor.communication.additionalInfoRequested = true;
    vendor.communication.sentMessages = vendor.communication.sentMessages || [];

    const sentEntry = {
      subject,
      body,
      sentBy,
      sentAt: new Date(),
      channel: 'PORTAL_EMAIL_LOG',
      deliveryStatus: 'DISPATCHED_BY_ADMIN'
    };
    vendor.communication.sentMessages.push(sentEntry);

    vendor.auditTrail = vendor.auditTrail || [];
    vendor.auditTrail.push({
      action: 'VENDOR_COMMUNICATION_SENT',
      actor: sentBy,
      previousStatus: vendor.status,
      newStatus: vendor.status,
      notes: `Follow-up message sent to ${vendor.companyEmail}: "${subject}"`,
      timestamp: new Date()
    });

    await vendor.save();

    return res.json({
      success: true,
      vendor: sanitizeVendorForClient(vendor),
      sentEntry,
      message: `Communication logged as sent to ${vendor.companyEmail}.`
    });
  } catch (error) {
    console.error('Send communication error:', error);
    return res.status(500).json({ message: 'Error sending vendor communication', error: error.message });
  }
});

module.exports = router;
