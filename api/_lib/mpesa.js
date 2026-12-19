const { createClient } = require("@supabase/supabase-js");

const darajaBaseUrl = () => process.env.DARAJA_ENV === "production"
	? "https://api.safaricom.co.ke"
	: "https://sandbox.safaricom.co.ke";

const getAdminClient = () => {
	const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
	if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
		throw new Error("Server Supabase configuration is missing.");
	}
	return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
		auth: { autoRefreshToken: false, persistSession: false },
	});
};

const requireAuth = async (req, admin) => {
	const authorization = req.headers.authorization || "";
	const match = authorization.match(/^Bearer\s+(.+)$/i);
	if (!match) return null;
	const { data: { user }, error } = await admin.auth.getUser(match[1]);
	return error ? null : user;
};

const normalizePhone = (value) => {
	if (typeof value !== "string") return null;
	let digits = value.replace(/\D/g, "");
	if (digits.length === 10 && digits.startsWith("0")) digits = `254${digits.slice(1)}`;
	else if (digits.length === 9 && /^[17]/.test(digits)) digits = `254${digits}`;
	return /^254[17]\d{8}$/.test(digits) ? digits : null;
};

const getDarajaConfig = () => {
	const config = {
		consumerKey: process.env.DARAJA_CONSUMER_KEY,
		consumerSecret: process.env.DARAJA_CONSUMER_SECRET,
		shortcode: process.env.DARAJA_SHORTCODE,
		passkey: process.env.DARAJA_PASSKEY,
		callbackUrl: process.env.DARAJA_CALLBACK_URL,
		accountReference: process.env.DARAJA_ACCOUNT_REFERENCE || "Rent",
		transactionType: process.env.DARAJA_TRANSACTION_TYPE || "CustomerPayBillOnline",
	};
	if (Object.values(config).some((value) => !value)) {
		throw new Error("Daraja server configuration is incomplete.");
	}
	if (!["sandbox", "production"].includes(process.env.DARAJA_ENV || "sandbox")) {
		throw new Error("DARAJA_ENV must be sandbox or production.");
	}
	if (!["CustomerPayBillOnline", "CustomerBuyGoodsOnline"].includes(config.transactionType)) {
		throw new Error("DARAJA_TRANSACTION_TYPE must be CustomerPayBillOnline or CustomerBuyGoodsOnline.");
	}
	if (config.accountReference.length > 12) {
		throw new Error("DARAJA_ACCOUNT_REFERENCE must be 12 characters or fewer.");
	}
	return config;
};

const getTimestamp = () => {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: "Africa/Nairobi",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	}).formatToParts(new Date());
	const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
	return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
};

const getAccessToken = async (config) => {
	const credentials = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString("base64");
	const response = await fetch(`${darajaBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
		headers: { Authorization: `Basic ${credentials}` },
		signal: AbortSignal.timeout(15000),
	});
	const result = await response.json();
	if (!response.ok || !result.access_token) {
		const error = new Error("Safaricom authentication failed. Check the Daraja credentials and environment.");
		error.safeToFail = true;
		throw error;
	}
	return result.access_token;
};

const darajaRequest = async (path, token, body) => {
	const response = await fetch(`${darajaBaseUrl()}${path}`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(20000),
	});
	const result = await response.json();
	if (!response.ok) {
		const error = new Error(result.errorMessage || "Safaricom rejected the request.");
		error.safeToFail = response.status < 500;
		throw error;
	}
	return result;
};

const sendStkPush = async (config, phone, amount) => {
	const timestamp = getTimestamp();
	const password = Buffer.from(`${config.shortcode}${config.passkey}${timestamp}`).toString("base64");
	const token = await getAccessToken(config);
	const result = await darajaRequest("/mpesa/stkpush/v1/processrequest", token, {
		BusinessShortCode: config.shortcode,
		Password: password,
		Timestamp: timestamp,
		TransactionType: config.transactionType,
		Amount: amount,
		PartyA: phone,
		PartyB: config.shortcode,
		PhoneNumber: phone,
		CallBackURL: config.callbackUrl,
		AccountReference: config.accountReference,
		TransactionDesc: "Rent payment",
	});
	if (result.ResponseCode !== "0") {
		const error = new Error(result.ResponseDescription || "Safaricom did not accept the STK request.");
		error.safeToFail = true;
		throw error;
	}
	return result;
};

const queryStkStatus = async (config, checkoutRequestId) => {
	const timestamp = getTimestamp();
	const password = Buffer.from(`${config.shortcode}${config.passkey}${timestamp}`).toString("base64");
	const token = await getAccessToken(config);
	return darajaRequest("/mpesa/stkpushquery/v1/query", token, {
		BusinessShortCode: config.shortcode,
		Password: password,
		Timestamp: timestamp,
		CheckoutRequestID: checkoutRequestId,
	});
};

const json = (res, status, body) => {
	res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
	res.end(JSON.stringify(body));
};

module.exports = {
	darajaBaseUrl,
	getAdminClient,
	getDarajaConfig,
	json,
	normalizePhone,
	queryStkStatus,
	requireAuth,
	sendStkPush,
};
