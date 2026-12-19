const {
	getAdminClient,
	getDarajaConfig,
	json,
	normalizePhone,
	requireAuth,
	sendStkPush,
} = require("../_lib/mpesa");

module.exports = async (req, res) => {
	if (req.method !== "POST") return json(res, 405, { error: "Method not allowed." });

	let admin;
	try {
		admin = getAdminClient();
		const user = await requireAuth(req, admin);
		if (!user) return json(res, 401, { error: "Sign in again to initiate a payment." });

		const config = getDarajaConfig();
		const amount = req.body?.amount;
		const phone = normalizePhone(req.body?.phone);
		if (!Number.isSafeInteger(amount) || amount < 1 || amount > 150000) {
			return json(res, 400, { error: "Enter a whole-shilling amount between Ksh 1 and Ksh 150,000." });
		}
		if (!phone) return json(res, 400, { error: "Enter a valid Kenyan M-Pesa phone number." });

		const { data: paymentId, error: reserveError } = await admin.rpc("create_payment_attempt", {
			p_resident_id: user.id,
			p_amount: amount,
			p_phone: phone,
		});
		if (reserveError) {
			if (reserveError.message.includes("INSUFFICIENT_BALANCE")) {
				return json(res, 400, { error: "The amount exceeds your available rent balance." });
			}
			if (reserveError.message.includes("PAYMENT_PENDING")) {
				return json(res, 409, { error: "A payment request is already in progress. Wait for it to finish before trying again." });
			}
			console.error("Could not reserve M-Pesa payment:", reserveError.message);
			return json(res, 500, { error: "Could not create the payment request. Please try again." });
		}

		let result;
		try {
			result = await sendStkPush(config, phone, amount);
			if (!result.CheckoutRequestID || !result.MerchantRequestID) {
				throw new Error("Safaricom accepted the request without returning tracking identifiers.");
			}
		} catch (error) {
			if (error.safeToFail) {
				const { error: updateError } = await admin.from("payments")
					.update({ status: "failed", result_description: "M-Pesa request could not be started." })
					.eq("id", paymentId);
				if (updateError) console.error("Could not mark failed M-Pesa request:", updateError.message);
			}
			console.error("Safaricom STK Push failed:", error.message);
			const message = error.safeToFail
				? "M-Pesa could not start the prompt. Check the number and try again."
				: "The M-Pesa request status is unclear. Check your payment history or contact support before retrying.";
			return json(res, 502, { error: message });
		}

		const { error: updateError } = await admin.from("payments")
			.update({
				checkout_request_id: result.CheckoutRequestID,
				merchant_request_id: result.MerchantRequestID,
				result_description: result.CustomerMessage || "STK prompt sent.",
			})
			.eq("id", paymentId);
		if (updateError) {
			console.error("Could not save M-Pesa request identifiers:", updateError.message);
			return json(res, 500, { error: "The prompt was sent, but its status could not be saved. Contact support before retrying." });
		}

		return json(res, 202, {
			message: "M-Pesa prompt sent. Approve it on your phone to complete payment.",
		});
	} catch (error) {
		console.error("M-Pesa initiation failed:", error.message);
		if (error.message.includes("configuration")) {
			return json(res, 503, { error: "M-Pesa payments are not configured yet. Contact the property manager." });
		}
		return json(res, 500, { error: "Could not start the M-Pesa request. Please try again." });
	}
};
