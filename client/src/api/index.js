import axios from 'axios';

// Cases
export const getDashboard = () => axios.get('/api/admin/dashboard');
export const getBureaus = () => axios.get('/api/admin/bureaus');
export const runDeadlineCheck = () => axios.post('/api/admin/run-deadline-check');

export const getComplaints = (params) => axios.get('/api/complaints', { params });
export const getComplaintById = (id) => axios.get(`/api/complaints/${id}`);
export const createComplaint = (data) => axios.post('/api/complaints', data, { headers: { 'Content-Type': 'multipart/form-data' } });
export const updateStatus = (id, data) => axios.patch(`/api/complaints/${id}/status`, data);
export const addRemark = (id, data) => axios.post(`/api/complaints/${id}/remarks`, data, { headers: { 'Content-Type': 'multipart/form-data' } });
export const coordinateCase = (id, data) => axios.post(`/api/complaints/${id}/coordinate`, data);

// Reference data and duplicate pre-check
export const getMeta = () => axios.get('/api/complaints/meta');
export const checkDuplicates = (params) => axios.get('/api/complaints/duplicates', { params });

// Overlap and coordination
export const getOverlapAlerts = () => axios.get('/api/complaints/overlap-alerts');
export const getInstitutionOverlaps = () => axios.get('/api/complaints/institution-overlaps');
export const getInstitutionCoordination = (id) => axios.get(`/api/complaints/institutions/${id}/coordination`);
export const recordCoordination = (id, data) => axios.post(`/api/complaints/institutions/${id}/coordination`, data);
export const resolveOverlap = (id, data) => axios.patch(`/api/complaints/overlap/${id}/resolve`, data);

// Notifications
export const getNotifications = (params) => axios.get('/api/complaints/notifications', { params });
export const markRead = (data) => axios.patch('/api/complaints/notifications/read', data || {});

// Institutions
export const getInstitutions = (params) => axios.get('/api/complaints/institutions', { params });
export const createInstitution = (data) => axios.post('/api/complaints/institutions', data);
export const updateInstitution = (id, data) => axios.patch(`/api/complaints/institutions/${id}`, data);
export const getInstitutionProfile = (id) => axios.get(`/api/complaints/institutions/${id}/profile`);
export const getOfficers = () => axios.get('/api/auth/officers');

// Duplicate institutions and case links
export const getDuplicateCandidates = (id) => axios.get(`/api/complaints/institutions/${id}/duplicate-candidates`);
export const reviewDuplicate = (id, data) => axios.post(`/api/complaints/institutions/${id}/duplicate-review`, data);
export const getCaseLinks = (id) => axios.get(`/api/complaints/${id}/links`);
export const linkCase = (id, data) => axios.post(`/api/complaints/${id}/link`, data);
export const unlinkCase = (id) => axios.post(`/api/complaints/${id}/unlink`);

// Coordination, complaint comparison, next actions, institution responses
export const assignCoordinatingOfficer = (id, data) => axios.post(`/api/complaints/institutions/${id}/coordinator`, data);
export const getSimilarComplaints = (id) => axios.get(`/api/complaints/${id}/similar`);
export const reviewComplaintSimilarity = (id, data) => axios.post(`/api/complaints/${id}/similar-review`, data);
export const createNextAction = (id, data) => axios.post(`/api/complaints/${id}/next-actions`, data);
export const updateNextAction = (id, actionId, data) => axios.patch(`/api/complaints/${id}/next-actions/${actionId}`, data);
export const createInstitutionRequest = (id, data) => axios.post(`/api/complaints/${id}/institution-requests`, data);
export const updateInstitutionRequest = (id, requestId, data) => axios.patch(`/api/complaints/${id}/institution-requests/${requestId}`, data);

// Reports
export const getBureauReport = (params) => axios.get('/api/reports/bureau', { params });
export const getRegionReport = (params) => axios.get('/api/reports/region', { params });
export const getInstitutionReport = (params) => axios.get('/api/reports/institution', { params });
export const getAgeingReport = (params) => axios.get('/api/reports/ageing', { params });
export const getOverlapReport = () => axios.get('/api/reports/overlap');
export const getStatusReport = (params) => axios.get('/api/reports/status', { params });
export const getTrends = (params) => axios.get('/api/reports/trends', { params });

// Admin
export const getAllUsers = () => axios.get('/api/admin/users');
export const registerUser = (data) => axios.post('/api/auth/register', data);
export const updateUser = (id, data) => axios.patch(`/api/admin/users/${id}`, data);
export const toggleUserActive = (id) => axios.patch(`/api/admin/users/${id}/toggle-active`);
export const resetUserPassword = (id, data) => axios.patch(`/api/admin/users/${id}/reset-password`, data);

