import { createClient } from "@supabase/supabase-js";

const authView = document.getElementById("authView");
const dashboard = document.getElementById("residentDashboard");
const authForm = document.getElementById("authForm");
const authError = document.getElementById("authError");
const authName = document.getElementById("authName");
const authNameLabel = document.getElementById("authNameLabel");
const authHeading = document.getElementById("authHeading");
const authDescription = document.getElementById("authDescription");
const authAudience = document.getElementById("authAudience");
const authSubmit = document.getElementById("authSubmit");
const authSwitch = document.getElementById("authSwitch");
const authSwitchText = document.getElementById("authSwitchText");
const residentAuthSwitch = document.getElementById("residentAuthSwitch");
const residentModeButton = document.getElementById("residentModeButton");
const adminModeButton = document.getElementById("adminModeButton");
const adminProvisioningNote = document.getElementById("adminProvisioningNote");
const adminView = document.getElementById("adminView");
const adminWelcome = document.getElementById("adminWelcome");
const adminSignOutButton = document.getElementById("adminSignOutButton");
const paymentForm = document.getElementById("paymentForm");
const amountInput = document.getElementById("paymentAmount");
const phoneInput = document.getElementById("phoneNumber");
const historyList = document.getElementById("historyList");
const numberFormat = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 });
const formatMoney = (amount) => `Ksh ${numberFormat.format(amount)}`;

let supabase;
let signingUp = window.havenSigningUp ?? false;
let adminMode = false;
let toastTimer;

const showError = (element, message) => {
	element.textContent = message;
	element.hidden = false;
};

const showToast = (message) => {
	const toast = document.getElementById("toast");
	toast.textContent = message;
	toast.classList.add("show");
	window.clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => toast.classList.remove("show"), 4200);
};

const updateAuthUi = () => {
	const isAdminMode = adminMode;
	residentModeButton.setAttribute("aria-selected", String(!isAdminMode));
	adminModeButton.setAttribute("aria-selected", String(isAdminMode));
	authAudience.textContent = isAdminMode ? "Administrator access" : "Resident portal";
	authHeading.textContent = isAdminMode
		? "Administrator sign in"
		: signingUp ? "Create your resident account" : "Sign in to your account";
	authDescription.textContent = isAdminMode
		? "Sign in with an administrator account provisioned by your Haven owner."
		: "Manage your home and make rent payments securely.";
	authSubmit.textContent = isAdminMode ? "Sign in to admin portal" : signingUp ? "Create account" : "Sign in";
	residentAuthSwitch.hidden = isAdminMode;
	adminProvisioningNote.hidden = !isAdminMode;
	authName.hidden = !signingUp || isAdminMode;
	authNameLabel.hidden = !signingUp || isAdminMode;
	authName.required = signingUp && !isAdminMode;
	document.getElementById("authPassword").autocomplete = signingUp && !isAdminMode ? "new-password" : "current-password";
	if (!isAdminMode) {
		authSwitchText.textContent = signingUp ? "Already have an account?" : "New to Haven?";
		authSwitch.textContent = signingUp ? "Sign in" : "Create an account";
	}
	authError.hidden = true;
};

authSwitch.addEventListener("click", () => {
	if (adminMode) return;
	signingUp = !signingUp;
	window.havenSigningUp = signingUp;
	updateAuthUi();
});

residentModeButton.addEventListener("click", () => {
	adminMode = false;
	signingUp = false;
	window.havenSigningUp = false;
	updateAuthUi();
});

adminModeButton.addEventListener("click", () => {
	adminMode = true;
	signingUp = false;
	window.havenSigningUp = false;
	updateAuthUi();
});

updateAuthUi();

const normalizeKenyanPhone = (value) => {
	let digits = value.replace(/\D/g, "");
	if (digits.length === 10 && digits.startsWith("0")) digits = `254${digits.slice(1)}`;
	else if (digits.length === 9 && /^[17]/.test(digits)) digits = `254${digits}`;
	return /^254[17]\d{8}$/.test(digits) ? digits : null;
};

const statusLabel = (status) => ({
	pending: "Awaiting M-Pesa",
	succeeded: "Completed",
	failed: "Not completed",
}[status] ?? "Processing");

const renderPayments = (payments) => {
	historyList.replaceChildren();
	if (!payments.length) {
		const empty = document.createElement("p");
		empty.className = "empty-history";
		empty.textContent = "Your payment activity will appear here.";
		historyList.append(empty);
		return;
	}

	for (const payment of payments) {
		const item = document.createElement("div");
		item.className = "history-item";
		const info = document.createElement("span");
		info.className = "history-info";
		const title = document.createElement("strong");
		title.textContent = `${formatMoney(payment.amount)} rent`;
		const detail = document.createElement("span");
		const date = new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeStyle: "short" })
			.format(new Date(payment.created_at));
		detail.textContent = `${date} · M-Pesa (+${payment.phone})`;
		info.append(title, detail);
		const state = document.createElement("span");
		state.className = "history-amount";
		const stateLabel = document.createElement("strong");
		stateLabel.textContent = statusLabel(payment.status);
		const receipt = document.createElement("span");
		receipt.textContent = payment.mpesa_receipt_number || "";
		state.append(stateLabel, receipt);
		item.append(info, state);
		historyList.append(item);
	}
};

const loadDashboard = async (user) => {
	const [{ data: profile, error: profileError }, { data: payments, error: paymentsError }] = await Promise.all([
		supabase.from("profiles")
			.select("full_name, property_name, unit_number, rent_balance")
			.eq("id", user.id)
			.single(),
		supabase.from("payments")
			.select("id, amount, phone, status, mpesa_receipt_number, created_at")
			.order("created_at", { ascending: false })
			.limit(20),
	]);

	if (profileError) throw new Error(`Could not load your resident profile: ${profileError.message}`);
	if (paymentsError) throw new Error(`Could not load your payment history: ${paymentsError.message}`);

	const name = profile.full_name || user.email || "Resident";
	const balance = Number(profile.rent_balance);
	const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
	const property = profile.property_name || "Property not assigned";
	const unit = profile.unit_number || "Unit not assigned";
	document.getElementById("pageTitle").textContent = `Welcome, ${name}`;
	document.querySelector(".user-name").textContent = name;
	document.querySelector(".user-email").textContent = user.email || "Resident account";
	document.getElementById("residentAvatar").textContent = initials || "R";
	document.getElementById("propertyName").textContent = property;
	document.getElementById("propertyUnit").textContent = unit;
	document.querySelector(".property-switch").setAttribute("aria-label", `Current property: ${property}, ${unit}`);
	document.getElementById("residentUnit").textContent = [property, unit].join(" · ");
	document.getElementById("balanceAmount").textContent = formatMoney(balance);
	document.getElementById("maxDue").textContent = formatMoney(balance);
	document.getElementById("balanceNote").textContent = property;
	amountInput.max = String(balance);
	amountInput.value = balance > 0 ? String(balance) : "";
	amountInput.disabled = balance <= 0;
	paymentForm.querySelector(".submit-button").disabled = balance <= 0;
	paymentForm.querySelector(".submit-button").textContent = balance > 0 ? "Send M-Pesa prompt" : "No balance due";
	document.getElementById("payFromBalance").disabled = balance <= 0;
	document.getElementById("dueStatus").textContent = balance > 0 ? "Due" : "Paid";
	renderPayments(payments);
};

const enterDashboard = async (user) => {
	if (user.app_metadata?.role === "admin") {
		adminMode = true;
		updateAuthUi();
		authView.hidden = true;
		dashboard.hidden = true;
		adminView.hidden = false;
		adminWelcome.textContent = `Signed in as ${user.email || "Haven administrator"}.`;
		return;
	}
	if (adminMode) {
		authView.hidden = false;
		dashboard.hidden = true;
		adminView.hidden = true;
		showError(authError, "This account is not provisioned for administrator access. Ask your Haven owner to approve it.");
		void supabase.auth.signOut();
		return;
	}
	authView.hidden = true;
	dashboard.hidden = false;
	adminView.hidden = true;
	authError.hidden = true;
	try {
		await loadDashboard(user);
	} catch (error) {
		dashboard.hidden = true;
		authView.hidden = false;
		showError(authError, error.message);
	}
};

document.getElementById("todayLabel").textContent =
	new Intl.DateTimeFormat("en-KE", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date());

authForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (!supabase) {
		showError(authError, "Login is not configured yet. Add the Supabase project URL and public anon key to the deployment environment.");
		return;
	}
	authError.hidden = true;
	authSubmit.disabled = true;
	try {
		const email = document.getElementById("authEmail").value.trim();
		const password = document.getElementById("authPassword").value;
		const result = signingUp && !adminMode
			? await supabase.auth.signUp({
				email,
				password,
				options: { data: { full_name: authName.value.trim() } },
			})
			: await supabase.auth.signInWithPassword({ email, password });
		if (result.error) throw result.error;
		if (signingUp && !result.data.session) {
			showError(authError, "Check your email to confirm your account, then sign in. Ask your property manager to assign your rent balance.");
		} else if (result.data.user) {
			await enterDashboard(result.data.user);
		}
	} catch (error) {
		showError(authError, error.message || "Sign-in failed. Please try again.");
	} finally {
		authSubmit.disabled = false;
	}
});

paymentForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (!supabase) return showToast("Payment service is not configured.");
	const amount = Number(amountInput.value);
	if (!Number.isSafeInteger(amount) || amount <= 0 || amount > Number(amountInput.max)) {
		amountInput.setCustomValidity(`Enter a whole-shilling amount between Ksh 1 and ${formatMoney(Number(amountInput.max))}.`);
		amountInput.reportValidity();
		amountInput.setCustomValidity("");
		return;
	}
	const phone = normalizeKenyanPhone(phoneInput.value);
	if (!phone) {
		phoneInput.setCustomValidity("Enter a valid Kenyan mobile number, such as 0712 345 678 or +254 712 345 678.");
		phoneInput.reportValidity();
		phoneInput.setCustomValidity("");
		return;
	}

	const button = paymentForm.querySelector(".submit-button");
	button.disabled = true;
	button.textContent = "Sending M-Pesa prompt…";
	try {
		const { data: { session }, error: sessionError } = await supabase.auth.getSession();
		if (sessionError) throw sessionError;
		if (!session) throw new Error("Your session expired. Sign in again to continue.");
		const response = await fetch("/api/mpesa/stk", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"Authorization": `Bearer ${session.access_token}`,
			},
			body: JSON.stringify({ amount, phone }),
		});
		const result = await response.json();
		if (!response.ok) throw new Error(result.error || "Could not start the M-Pesa request.");
		showToast("M-Pesa prompt sent. Check your phone and enter your M-Pesa PIN to approve.");
		await loadDashboard(session.user);
	} catch (error) {
		showToast(error.message || "Could not start the M-Pesa request. Please try again.");
	} finally {
		button.disabled = false;
		button.textContent = "Send M-Pesa prompt";
	}
});

phoneInput.addEventListener("input", () => phoneInput.setCustomValidity(""));
document.getElementById("payFromBalance").addEventListener("click", () => {
	document.getElementById("payment").scrollIntoView({ behavior: "smooth", block: "start" });
	amountInput.focus({ preventScroll: true });
});
document.getElementById("signOutButton").addEventListener("click", async () => {
	const { error } = await supabase.auth.signOut();
	if (error) {
		showToast(`Could not sign out: ${error.message}`);
		return;
	}
	dashboard.hidden = true;
	adminView.hidden = true;
	authView.hidden = false;
});
adminSignOutButton.addEventListener("click", async () => {
	const { error } = await supabase.auth.signOut();
	if (error) {
		showToast(`Could not sign out: ${error.message}`);
		return;
	}
	adminView.hidden = true;
	authView.hidden = false;
	adminMode = true;
	updateAuthUi();
});
document.getElementById("viewHistory").addEventListener("click", async () => {
	const { data: { user } } = await supabase.auth.getUser();
	if (user) await enterDashboard(user);
	document.getElementById("history").scrollIntoView({ behavior: "smooth", block: "start" });
});
document.querySelectorAll(".nav a").forEach((link) => {
	link.addEventListener("click", () => {
		document.querySelectorAll(".nav a").forEach((item) => item.classList.remove("active"));
		link.classList.add("active");
	});
});

const chatPanel = document.getElementById("chatPanel");
const chatLauncher = document.getElementById("chatLauncher");
const chatMessages = document.getElementById("chatMessages");
const chatInput = document.getElementById("chatInput");

const appendChatMessage = (message, sender) => {
	const bubble = document.createElement("p");
	bubble.className = `chat-message${sender === "user" ? " user" : ""}`;
	bubble.textContent = message;
	chatMessages.append(bubble);
	chatMessages.scrollTop = chatMessages.scrollHeight;
};

const getChatReply = (question) => {
	const text = question.toLowerCase();
	if (/admin|administrator|manager/.test(text)) {
		return "Administrator access is provisioned by the Haven owner. Choose Administrator on the sign-in page and use an approved admin account.";
	}
	if (/receipt|history|transaction|status|paid|spent/.test(text)) {
		return "Your confirmed payments appear under Recent activity. The resident portal shows your 20 most recent provider-confirmed payments.";
	}
	if (/balance|rent|due|amount/.test(text)) {
		return "Your current balance appears after you sign in. If your property or balance is missing, ask your property manager to update your resident profile.";
	}
	if (/pay|mpesa|m-pesa|prompt|destination|where.*go/.test(text)) {
		return "Enter the resident's own M-Pesa phone number to receive the STK prompt. Approved funds go to the property's configured Paybill or Till. Never share your PIN.";
	}
	if (/sign.?up|account|email|password/.test(text)) {
		return "Residents can create an account from the Resident tab. Admin accounts are created separately by the Haven owner.";
	}
	return "I can help with rent balances, M-Pesa payments, payment history, and admin access. For property-specific questions, contact your property manager.";
};

chatLauncher.addEventListener("click", () => {
	chatPanel.hidden = !chatPanel.hidden;
	chatLauncher.setAttribute("aria-expanded", String(!chatPanel.hidden));
	if (!chatPanel.hidden) chatInput.focus();
});

document.getElementById("chatClose").addEventListener("click", () => {
	chatPanel.hidden = true;
	chatLauncher.setAttribute("aria-expanded", "false");
	chatLauncher.focus();
});

document.getElementById("chatForm").addEventListener("submit", (event) => {
	event.preventDefault();
	const question = chatInput.value.trim();
	if (!question) return;
	appendChatMessage(question, "user");
	chatInput.value = "";
	window.setTimeout(() => appendChatMessage(getChatReply(question), "assistant"), 180);
});

async function initializeSupabase() {
	const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
	const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
	if (supabaseUrl && supabaseAnonKey) {
		supabase = createClient(supabaseUrl, supabaseAnonKey);
		supabase.auth.onAuthStateChange((_event, session) => {
			window.setTimeout(() => {
				if (session?.user) void enterDashboard(session.user);
				else {
					dashboard.hidden = true;
					adminView.hidden = true;
					authView.hidden = false;
				}
			}, 0);
		});
		const { data: { session }, error } = await supabase.auth.getSession();
		if (error) showError(authError, `Could not restore your session: ${error.message}`);
		else if (session?.user) await enterDashboard(session.user);
	} else {
		authView.hidden = false;
		dashboard.hidden = true;
		adminView.hidden = true;
	}

	window.havenAppReady = true;
}

void initializeSupabase();
