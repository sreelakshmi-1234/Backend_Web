const crypto = require('crypto');
const db = require('../../db');


async function razorpayWebhook(req, res) {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const body = req.body.toString(); 
    const expected = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');

    if (signature !== expected) {
      console.warn('Invalid webhook signature');
      return res.status(400).send('invalid signature');
    }

    const payload = JSON.parse(body);
    const event = payload.event;

    if (event === 'payment.captured') {
      const p = payload.payload.payment.entity;
      const clinic_id = p.notes && p.notes.clinic_id ? Number(p.notes.clinic_id) : null;
      if (!clinic_id) {
        console.warn('Webhook: captured payment has no clinic_id in notes', p.id);
        return res.status(200).send('ok');
      }

     
      const amountPaise = Number(p.amount);
      
      const [clinicRow] = await db.query('SELECT commission_percent FROM clinic_accounts WHERE clinic_id = ?', [clinic_id]);
      if (!clinicRow) {
        console.error('Clinic not found for webhook payment', clinic_id);
        return res.status(200).send('ok');
      }

      const commissionPercent = Number(clinicRow.commission_percent || 0);
      const superAdminSharePaise = Math.round(amountPaise * commissionPercent / 100);
      const clinicSharePaise = amountPaise - superAdminSharePaise;

     
      const amountRupees = (amountPaise / 100).toFixed(2);
      const superAdminShareRupees = (superAdminSharePaise / 100).toFixed(2);
      const clinicShareRupees = (clinicSharePaise / 100).toFixed(2);

      await db.query(
        `INSERT INTO clinic_payments
          (rzp_payment_id, rzp_order_id, clinic_id, super_admin_share, clinic_share, amount, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status=VALUES(status), super_admin_share=VALUES(super_admin_share), clinic_share=VALUES(clinic_share), amount=VALUES(amount)`,
        [p.id, p.order_id, clinic_id, superAdminShareRupees, clinicShareRupees, amountRupees, 'captured']
      );

      await db.query(
        `INSERT IGNORE INTO settlements (payment_id, clinic_id, amount, status)
         VALUES (?, ?, ?, 'pending')`,
        [p.id, clinic_id, clinicShareRupees]
      );
    }

    return res.status(200).send('ok');
  } catch (err) {
    console.error('Webhook handling error', err);
   
    return res.status(200).send('ok');
  }
}

module.exports = { razorpayWebhook };
