const {
	getAdminClient,
	getDarajaConfig,
	json,
	queryStkStatus,
} = require("../_lib/mpesa");

module.exports = async (req, res) => {
	if (req.method !== "POST") return json(res, 405, { error: "Method not allowed." });

	const checkoutRequestId = req.body?.Body?.stkCallback?.CheckoutRequestID;
	if (typeof checkoutRequestId !== "string" || checkoutRequestId.length > 100) {
		return json(res, 400, { error: "Invalid M-Pesa callback." });
	}

	try {
		const admin = getAdminClient();
		const { data: payment, error: lookupError } = await admin.from("payments")
			.select("id, status")
			.eq("checkout_request_id", checkoutRequestId)
			.maybeSingle();
		if (lookupError) throw new Error(`Payment lookup failed: ${lookupError.message}`);
		if (!payment) {
			return json(res, 503, { ResultCode: 1, ResultDesc: "Payment request is not ready yet." });
		}
		if (payment.status !== "pending") {
			return json(res, 200, { ResultCode: 0, ResultDesc: "Callback received." });
		}

		const providerStatus = await queryStkStatus(getDarajaConfig(), checkoutRequestId);
		if (String(providerStatus.ResultCode) === "0") {
			const callbackItems = req.body.Body.stkCallback.CallbackMetadata?.Item || [];
			const receipt = callbackItems.find((item) => item.Name === "MpesaReceiptNumber")?.Value;
			const { error } = await admin.rpc("confirm_mpesa_payment", {
				p_payment_id: payment.id,
				p_receipt: typeof receipt === "string" ? receipt : null,
			});
			if (error) throw new Error(`Could not confirm M-Pesa payment: ${error.message}`);
		} else if (providerStatus.ResultCode !== undefined) {
			const { error } = await admin.from("payments")
				.update({
					status: "failed",
					result_description: "M-Pesa transaction was not completed.",
				})
				.eq("id", payment.id)
				.eq("status", "pending");
			if (error) throw new Error(`Could not update M-Pesa payment status: ${error.message}`);
		}

		return json(res, 200, { ResultCode: 0, ResultDesc: "Callback processed." });
	} catch (error) {
		console.error("M-Pesa callback processing failed:", error.message);
		return json(res, 500, { ResultCode: 1, ResultDesc: "Callback processing failed." });
	}
};
