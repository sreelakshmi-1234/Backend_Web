// Map of clinicId -> Set of SSE response objects
const clinicClients = new Map();

/**
 * Register an incoming SSE connection for a specific clinic
 * @param {string|number} clinicId 
 * @param {import('express').Response} res 
 */
function addClinicClient(clinicId, res) {
  const id = String(clinicId);
  if (!clinicClients.has(id)) {
    clinicClients.set(id, new Set());
  }
  clinicClients.get(id).add(res);

  // Clean up when client disconnects
  res.on('close', () => {
    if (clinicClients.has(id)) {
      clinicClients.get(id).delete(res);
      if (clinicClients.get(id).size === 0) {
        clinicClients.delete(id);
      }
    }
  });
}

/**
 * Dispatch real-time update event to all connected clients for a clinic
 * @param {string|number} clinicId 
 * @param {object} data 
 */
function notifyClinicUpdate(clinicId, data) {
  const id = String(clinicId);
  if (clinicClients.has(id)) {
    const payload = `data: ${JSON.stringify({ clinic_id: Number(clinicId), ...data })}\n\n`;
    for (const res of clinicClients.get(id)) {
      try {
        res.write(payload);
      } catch (err) {
        console.error(`Error sending SSE to clinic ${id}:`, err);
      }
    }
  }
}

module.exports = {
  addClinicClient,
  notifyClinicUpdate,
};
