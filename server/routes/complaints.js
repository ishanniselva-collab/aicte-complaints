const router = require('express').Router();
const multer = require('multer');
const path = require('path');
const { verifyToken, requireRole } = require('../middleware/auth');
const { WRITE_ROLES, COORDINATION_ROLES } = require('../config/constants');
const {
  createComplaint, getComplaints, getComplaintById, updateComplaintStatus,
  addRemark, resolveOverlap, getOverlapAlerts, getNotifications,
  markNotificationsRead, getInstitutions, createInstitution, updateInstitution, getInstitutionProfile,
  getMeta, checkDuplicates, getInstitutionOverlaps, getInstitutionCoordination,
  recordCoordination, coordinateCase,
  getInstitutionDuplicateCandidates, reviewInstitutionDuplicate,
  getCaseLinks, linkCaseToLead, unlinkCase,
  assignCoordinatingOfficer, getSimilarComplaints, reviewComplaintSimilarity,
  createNextAction, updateNextAction, createInstitutionRequest, updateInstitutionRequest,
} = require('../controllers/complaintController');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.round(Math.random() * 1e9) + path.extname(file.originalname)),
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    /pdf|jpg|jpeg|png|doc|docx/.test(path.extname(file.originalname).toLowerCase())
      ? cb(null, true) : cb(new Error('Invalid file type.'));
  },
});

const noReadOnly = requireRole(...WRITE_ROLES);
const coordinationOnly = requireRole(...COORDINATION_ROLES);

// Reference data and pre-submission checks (declared before /:id)
router.get('/meta', verifyToken, getMeta);
router.get('/duplicates', verifyToken, checkDuplicates);
router.get('/overlap-alerts', verifyToken, getOverlapAlerts);
router.get('/institution-overlaps', verifyToken, getInstitutionOverlaps);
router.get('/notifications', verifyToken, getNotifications);
router.patch('/notifications/read', verifyToken, markNotificationsRead);
router.get('/institutions', verifyToken, getInstitutions);
router.post('/institutions', verifyToken, requireRole('admin'), createInstitution);
router.patch('/institutions/:id', verifyToken, requireRole('admin'), updateInstitution);
router.get('/institutions/:id/profile', verifyToken, getInstitutionProfile);
router.get('/institutions/:id/duplicate-candidates', verifyToken, getInstitutionDuplicateCandidates);
router.post('/institutions/:id/duplicate-review', verifyToken, noReadOnly, reviewInstitutionDuplicate);
router.get('/institutions/:id/coordination', verifyToken, getInstitutionCoordination);
router.post('/institutions/:id/coordinator', verifyToken, coordinationOnly, assignCoordinatingOfficer);
router.post('/institutions/:id/coordination', verifyToken, coordinationOnly, recordCoordination);

// Cases
router.post('/', verifyToken, noReadOnly, upload.single('document'), createComplaint);
router.get('/', verifyToken, getComplaints);
router.get('/:id', verifyToken, getComplaintById);
router.patch('/:id/status', verifyToken, noReadOnly, updateComplaintStatus);
router.post('/:id/remarks', verifyToken, noReadOnly, upload.single('document'), addRemark);
router.post('/:id/coordinate', verifyToken, coordinationOnly, coordinateCase);
router.get('/:id/links', verifyToken, getCaseLinks);
router.post('/:id/link', verifyToken, noReadOnly, linkCaseToLead);
router.post('/:id/unlink', verifyToken, noReadOnly, unlinkCase);
router.get('/:id/similar', verifyToken, getSimilarComplaints);
router.post('/:id/similar-review', verifyToken, noReadOnly, reviewComplaintSimilarity);
router.post('/:id/next-actions', verifyToken, noReadOnly, createNextAction);
router.patch('/:id/next-actions/:actionId', verifyToken, noReadOnly, updateNextAction);
router.post('/:id/institution-requests', verifyToken, noReadOnly, createInstitutionRequest);
router.patch('/:id/institution-requests/:requestId', verifyToken, noReadOnly, updateInstitutionRequest);
router.patch('/overlap/:id/resolve', verifyToken, coordinationOnly, resolveOverlap);

module.exports = router;

