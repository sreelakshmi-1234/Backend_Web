const express = require('express');
const db = require('../../db');
const router = express.Router();
const paymentController = require('../../controllers/payments/paymentController');
const { authMiddleware, checkModulePermission  } = require('../../middleware/authMiddleware');
const {updatepayoutstatus} = require('../../controllers/payments/payoutsController');
const {verifyPayment,
    createOrUpdateClinic,
    getClinics,
    verifyBankAccount,
    toggleClinicAccountStatus,
    createOrder} = require('../../controllers/payments/clinicAccountController');
const { sendClinicPayout } = require('../../controllers/payments/payoutsController');
const { formatLocalDate } = require("../../utils/timeChange");
 router.post('/checkpayment',paymentController.getPaymentStatus);
// router.post('/create-order', paymentController.createOrder);
router.post('/verify-payment/razorpay', paymentController.verifyPayment);
router.post('/clinic/account/add/razorpay', createOrUpdateClinic);
router.post('/getclinicaccount', getClinics);
router.post('/clinic/account/verifyaccount',verifyBankAccount);
router.post('/clinic/account/changestatus',toggleClinicAccountStatus);
router.post("/create-order",authMiddleware, paymentController.createOrder);

//  router.post("/capture-payment", paymentController.capturePayment);
 router.post("/send-payout", sendClinicPayout);
// router.post("/webhook", paymentController.handleWebhook);



//payouts
router.post('/payments/razorpay_x/payoutstatus/update',updatepayoutstatus);


//bills
const { createBill,
        getBills,
        getBillItemsByBillId,
        getclinicsinbillsforpatinet,
        getBillPayments,
        getAllBills,
        getallBillPayments,
        generateInvoice,
        addAmountToBill,
        editDirectBill,
        deleteDirectBill} = require('../../controllers/payments/billsController');
router.post('/payments/createbill',authMiddleware, createBill);
router.post('/payments/bills/add-amount',authMiddleware, addAmountToBill);
router.post('/payments/bills/edit',authMiddleware, editDirectBill);
router.post('/payments/bills/delete',authMiddleware, deleteDirectBill);
router.post('/payments/addtoexistingbill',authMiddleware, addAmountToBill);
router.post('/payments/getbills',authMiddleware,getBills);
router.post('/payments/getbills/items',authMiddleware,getBillItemsByBillId);
router.post('/payments/bills/getclinics',authMiddleware,getclinicsinbillsforpatinet);
router.post('/payments/bills/getbillpayments',authMiddleware,getBillPayments);
router.post('/payments/getallbills',authMiddleware,getAllBills);
router.post('/payments/bills/itempayments',authMiddleware,getallBillPayments);
//invoice
router.post("/preview-invoice",authMiddleware,generateInvoice);

const cliniaccounts = require('../../controllers/cashfree/clinicAccountsController');
const cashfreepaymentController = require('../../controllers/cashfree/paymentController');
const cfpayoutController = require('../../controllers/cashfree/payoutsController');

router.post("/create-order/cashfree",authMiddleware, cashfreepaymentController.createOrder);
router.post("/verify-payment",authMiddleware, cashfreepaymentController.verifyPayment);
router.post("/cashfree/webhook", express.raw({ type: "application/json" }), cashfreepaymentController.cashfreeWebhook);
router.post('/clinic/account/add', cliniaccounts.createOrUpdateClinic);
router.get('/clinic/account/get',authMiddleware, cliniaccounts.getClinicaccount);
router.post("/clinic/account/beneficiary/check", authMiddleware,cliniaccounts.checkBeneficiaryExistsController);
router.post('/payouts/update',cfpayoutController.updatePayoutStatus);
// router.post('/clinic/account/onboard',cliniaccounts.onboardAllClinics);
module.exports = router;
