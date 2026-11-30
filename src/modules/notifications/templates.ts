import type { NotificationChannel } from "@prisma/client";

type Copy = { title: string; body: string };
interface Template {
  channels: NotificationChannel[];
  ar: Copy;
  en: Copy;
}

/** Bilingual notification templates. `{param}` placeholders are filled at send time. */
export const TEMPLATES = {
  welcome: {
    channels: ["IN_APP"],
    ar: { title: "مرحباً بك في إسعاد باي", body: "تم إنشاء حسابك. أكمل التحقق من رقم الهاتف والبريد ثم وثّق هويتك لتفعيل المحفظة." },
    en: { title: "Welcome to ESAAD PAY", body: "Your account is ready. Verify your phone and e-mail, then complete identity verification to activate your wallet." },
  },
  "account.verified": {
    channels: ["IN_APP"],
    ar: { title: "تم التحقق من بيانات التواصل", body: "تم تأكيد رقم الهاتف والبريد الإلكتروني. الخطوة التالية: التحقق من الهوية." },
    en: { title: "Contact details verified", body: "Your phone number and e-mail are confirmed. Next step: identity verification." },
  },
  "kyc.submitted": {
    channels: ["IN_APP"],
    ar: { title: "استلمنا طلب التحقق", body: "طلبك رقم {reference} قيد المراجعة من فريق الامتثال." },
    en: { title: "Verification received", body: "Your application {reference} is waiting for review by our compliance team." },
  },
  "kyc.approved": {
    channels: ["IN_APP", "SMS", "EMAIL"],
    ar: { title: "تم توثيق هويتك", body: "تمت الموافقة على طلب التحقق. يمكنك الآن استخدام المحفظة وطلب البطاقات." },
    en: { title: "Identity verified", body: "Your verification was approved. You can now use your wallet and request cards." },
  },
  "kyc.rejected": {
    channels: ["IN_APP", "EMAIL"],
    ar: { title: "تعذّر قبول طلب التحقق", body: "السبب: {reason}. يمكنك تقديم طلب جديد بمستندات صحيحة." },
    en: { title: "Verification not approved", body: "Reason: {reason}. You can submit a new application with valid documents." },
  },
  "kyc.info_required": {
    channels: ["IN_APP", "EMAIL"],
    ar: { title: "مطلوب معلومات إضافية", body: "{message}" },
    en: { title: "More information needed", body: "{message}" },
  },
  "card.requested": {
    channels: ["IN_APP"],
    ar: { title: "تم استلام طلب البطاقة", body: "طلب بطاقة {network} {form} رقم {reference} قيد المراجعة." },
    en: { title: "Card request received", body: "Your {network} {form} card request {reference} is under review." },
  },
  "card.rejected": {
    channels: ["IN_APP"],
    ar: { title: "لم تتم الموافقة على طلب البطاقة", body: "{reason}" },
    en: { title: "Card request not approved", body: "{reason}" },
  },
  "card.issued": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "تم إصدار بطاقتك", body: "بطاقتك المنتهية بـ {last4} جاهزة." },
    en: { title: "Your card is issued", body: "Your card ending {last4} is ready." },
  },
  "card.activated": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "تم تفعيل البطاقة", body: "البطاقة المنتهية بـ {last4} مفعّلة الآن." },
    en: { title: "Card activated", body: "Your card ending {last4} is now active." },
  },
  "card.frozen": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "تم تجميد البطاقة", body: "البطاقة المنتهية بـ {last4} مجمّدة مؤقتاً." },
    en: { title: "Card frozen", body: "Your card ending {last4} is temporarily frozen." },
  },
  "card.unfrozen": {
    channels: ["IN_APP"],
    ar: { title: "تم إلغاء تجميد البطاقة", body: "البطاقة المنتهية بـ {last4} عادت للعمل." },
    en: { title: "Card unfrozen", body: "Your card ending {last4} is active again." },
  },
  "card.blocked": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "تم إيقاف البطاقة", body: "تم إيقاف البطاقة المنتهية بـ {last4} نهائياً." },
    en: { title: "Card blocked", body: "Your card ending {last4} has been permanently blocked." },
  },
  "card.delivery": {
    channels: ["IN_APP"],
    ar: { title: "تحديث توصيل البطاقة", body: "حالة التوصيل: {status}." },
    en: { title: "Card delivery update", body: "Delivery status: {status}." },
  },
  "purchase.approved": {
    channels: ["IN_APP", "PUSH"],
    ar: { title: "عملية شراء", body: "{amount} لدى {merchant} بالبطاقة {last4}." },
    en: { title: "Card purchase", body: "{amount} at {merchant} with card {last4}." },
  },
  "purchase.declined": {
    channels: ["IN_APP", "PUSH"],
    ar: { title: "رُفضت عملية دفع", body: "{amount} لدى {merchant}: {reason}." },
    en: { title: "Payment declined", body: "{amount} at {merchant}: {reason}." },
  },
  "deposit.completed": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "تمت إضافة الأموال", body: "أضيف {amount} إلى محفظتك. المرجع {reference}." },
    en: { title: "Money added", body: "{amount} was added to your wallet. Ref {reference}." },
  },
  "deposit.failed": {
    channels: ["IN_APP"],
    ar: { title: "تعذّرت عملية الإيداع", body: "لم تكتمل عملية الإيداع {reference}." },
    en: { title: "Deposit failed", body: "Deposit {reference} could not be completed." },
  },
  "withdrawal.processing": {
    channels: ["IN_APP"],
    ar: { title: "طلب السحب قيد التنفيذ", body: "سحب {amount} قيد المعالجة لدى الشريك. المرجع {reference}." },
    en: { title: "Withdrawal processing", body: "Your withdrawal of {amount} is being processed. Ref {reference}." },
  },
  "withdrawal.completed": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "اكتمل السحب", body: "تم تحويل {amount} إلى حسابك المصرفي. المرجع {reference}." },
    en: { title: "Withdrawal completed", body: "{amount} was sent to your bank account. Ref {reference}." },
  },
  "withdrawal.failed": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "تعذّر السحب", body: "أُعيد {amount} إلى محفظتك. المرجع {reference}." },
    en: { title: "Withdrawal failed", body: "{amount} was returned to your wallet. Ref {reference}." },
  },
  "transfer.sent": {
    channels: ["IN_APP"],
    ar: { title: "تم التحويل", body: "حوّلت {amount} إلى {name}." },
    en: { title: "Transfer sent", body: "You sent {amount} to {name}." },
  },
  "transfer.received": {
    channels: ["IN_APP", "SMS"],
    ar: { title: "استلمت تحويلاً", body: "استلمت {amount} من {name}." },
    en: { title: "Money received", body: "You received {amount} from {name}." },
  },
  "refund.completed": {
    channels: ["IN_APP"],
    ar: { title: "تم رد مبلغ", body: "أُعيد {amount} إلى محفظتك." },
    en: { title: "Refund received", body: "{amount} was refunded to your wallet." },
  },
  "adjustment.posted": {
    channels: ["IN_APP"],
    ar: { title: "تسوية على الحساب", body: "تمت تسوية معتمدة بقيمة {amount}. المرجع {reference}." },
    en: { title: "Account adjustment", body: "An approved adjustment of {amount} was posted. Ref {reference}." },
  },
  "security.login": {
    channels: ["IN_APP"],
    ar: { title: "تسجيل دخول جديد", body: "تم تسجيل الدخول إلى حسابك. إذا لم تكن أنت، غيّر كلمة المرور فوراً." },
    en: { title: "New sign-in", body: "Your account was signed in. If this wasn't you, change your password now." },
  },
  "security.password_changed": {
    channels: ["IN_APP", "SMS", "EMAIL"],
    ar: { title: "تم تغيير كلمة المرور", body: "تم تغيير كلمة المرور وتسجيل الخروج من الأجهزة الأخرى." },
    en: { title: "Password changed", body: "Your password was changed and other devices were signed out." },
  },
  "account.suspended": {
    channels: ["IN_APP", "EMAIL"],
    ar: { title: "تم تعليق الحساب", body: "تم تعليق حسابك مؤقتاً. تواصل مع الدعم للمزيد." },
    en: { title: "Account suspended", body: "Your account has been suspended. Please contact support." },
  },
  "account.reactivated": {
    channels: ["IN_APP"],
    ar: { title: "تمت إعادة تفعيل الحساب", body: "حسابك فعّال من جديد." },
    en: { title: "Account reactivated", body: "Your account is active again." },
  },
  "support.reply": {
    channels: ["IN_APP"],
    ar: { title: "رد جديد من الدعم", body: "تم الرد على التذكرة {ticket}." },
    en: { title: "New support reply", body: "Support replied to ticket {ticket}." },
  },
} satisfies Record<string, Template>;

export type TemplateKey = keyof typeof TEMPLATES;

export function renderTemplate(key: TemplateKey, locale: "ar" | "en", params: Record<string, string> = {}): Copy {
  const copy = TEMPLATES[key][locale];
  // Collapse a doubled full stop when a value already ends with one (e.g. a masked name "Ahmed H.").
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? "").replace(/\.\./g, ".");
  return { title: fill(copy.title), body: fill(copy.body) };
}
