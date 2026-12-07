import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { Button, Card, Icon, Input, Textarea } from "../design-system/components.js";
import { PALM_LOGO_PNG } from "../print/logo";
import { fetchPlace, fetchSuggestions, hasPlacesKey, type PlaceSuggestion } from "../lib/googleMaps";

/* The yard's palm and its green, the same ones on the printed invoice, so the
   tablet on the counter looks like it belongs to the shop and not to us. */
const YARD_NAME = "Surrey Hills Garden Supplies";
const BRAND: React.CSSProperties & Record<string, string> = {
  "--brand-primary": "#3f8a1f",
  "--brand-primary-hover": "#4c9c2a",
  "--brand-primary-press": "#336f19",
  "--brand-on-primary": "#ffffff",
  "--border-accent": "rgba(140,199,62,.6)",
  "--text-accent": "#3f8a1f",
  "--feedback-success": "#3f8a1f",
  "--feedback-success-bg": "rgba(140,199,62,.18)",
  "--om-chip-active-bg": "rgba(140,199,62,.16)",
  "--bg-app": "#f6f8f3",
  "--surface-raised": "#f1f5ec",
  "--surface-active": "#e4eed8",
  "--border-default": "#cfdac0",
};
const PALM_GREEN = "#8CC73E";

/* The intake page — #/intake.

   From the 24 Nov meeting: a lot of the yard's new customers do not have
   English as a first language, and taking their details across the counter
   means spelling every name twice. So the counter tablet (or a link texted to
   them) shows this page instead: they fill in their own name, phone, email,
   business and ABN in their own language, say at the end whether they are
   ordering as themselves or for a business, and are handed a short code. The
   desk types the code into "Add a customer" and the form is already full.

   It is deliberately a single page with nothing to sign in to. It writes
   through one database function that checks what it is given and hands back
   the code; nothing on this page can read anything. */

type Lang = "en" | "zh" | "vi" | "el" | "it" | "ar" | "hi";

/* Each language names itself and says "choose your language" in its own
   words, so the first screen reads to everyone at once. */
const LANGS: { id: Lang; label: string; choose: string; rtl?: boolean }[] = [
  { id: "en", label: "English", choose: "Choose your language" },
  { id: "zh", label: "中文", choose: "请选择您的语言" },
  { id: "vi", label: "Tiếng Việt", choose: "Chọn ngôn ngữ của bạn" },
  { id: "el", label: "Ελληνικά", choose: "Επιλέξτε τη γλώσσα σας" },
  { id: "it", label: "Italiano", choose: "Scegli la tua lingua" },
  { id: "ar", label: "العربية", choose: "اختر لغتك", rtl: true },
  { id: "hi", label: "हिन्दी", choose: "अपनी भाषा चुनें" },
];

/* A counter tablet is shared: once the code has been shown for a while the
   page goes back to the language screen for the next person. */
const KIOSK_RESET_MS = 90000;

type Strings = {
  welcome: string;
  title: string;
  intro: string;
  language: string;
  name: string;
  phone: string;
  email: string;
  business: string;
  company: string;
  tradingAs: string;
  abn: string;
  address: string;
  street: string;
  suburb: string;
  notes: string;
  kind: string;
  person: string;
  forBusiness: string;
  submit: string;
  sending: string;
  required: string;
  failed: string;
  thanks: string;
  yourCode: string;
  showCode: string;
  another: string;
  optional: string;
  next: string;
  back: string;
  step: string;
  streetHint: string;
  suburbHint: string;
  notesHint: string;
  deliverYes: string;
  deliverNo: string;
  outsideVic: string;
};

const T: Record<Lang, Strings> = {
  en: {
    welcome: "Welcome",
    title: "Your details",
    intro: "A few short questions. You will get a code at the end — show it at the counter or read it out over the phone and we will have everything ready.",
    language: "Language",
    name: "Your name",
    phone: "Mobile phone",
    email: "Email",
    business: "About the business",
    company: "Business name",
    tradingAs: "Trading as (if different)",
    abn: "ABN",
    address: "Where deliveries go",
    street: "Street address",
    suburb: "Suburb or postcode",
    notes: "Anything else we should know",
    kind: "I am ordering as",
    person: "Myself",
    forBusiness: "A business",
    submit: "Send",
    sending: "Sending…",
    required: "Please give your name and a phone number or email address.",
    failed: "That did not go through. Please try again, or ask at the counter.",
    thanks: "Thank you",
    yourCode: "Your code",
    showCode: "Show this code at the counter, or read it out on the phone, and we will have your details ready.",
    another: "Fill in another",
    optional: "optional",
    next: "Next",
    back: "Back",
    step: "Step {n} of {m}",
    streetHint: "Start typing your street and pick it from the list",
    suburbHint: "e.g. Surrey Hills or 3127",
    notesHint: "Gate codes, where to tip, who to call",
    deliverYes: "We deliver to {s}.",
    deliverNo: "{s} is outside our delivery area. You can still order for pickup, or ask at the counter.",
    outsideVic: "That address is outside Victoria.",
  },
  zh: {
    welcome: "欢迎光临",
    title: "您的资料",
    intro: "只需填写一次。您会收到一个简短的代码——在柜台出示或在电话中读出，我们就能立即找到您的资料。",
    language: "语言",
    name: "您的姓名",
    phone: "手机号码",
    email: "电子邮箱",
    business: "公司资料",
    company: "公司名称",
    tradingAs: "经营名称（如不同）",
    abn: "ABN（澳洲商业号码）",
    address: "送货地址",
    street: "街道地址",
    suburb: "区（Suburb）或邮编",
    notes: "其他需要我们知道的事项",
    kind: "我的订购身份是",
    person: "个人",
    forBusiness: "公司",
    submit: "提交",
    sending: "提交中…",
    required: "请填写您的姓名，以及电话号码或电子邮箱。",
    failed: "提交失败。请再试一次，或到柜台询问。",
    thanks: "谢谢",
    yourCode: "您的代码",
    showCode: "请在柜台出示此代码，或在电话中读出，我们就会准备好您的资料。",
    another: "再填一份",
    optional: "选填",
    next: "下一步",
    back: "返回",
    step: "第 {n} 步，共 {m} 步",
    streetHint: "输入街道名称并从列表中选择",
    suburbHint: "例如 Surrey Hills 或 3127",
    notesHint: "门禁密码、卸货位置、联系人",
    deliverYes: "我们可送货至 {s}。",
    deliverNo: "{s} 不在我们的送货范围内。您仍可下单自取，或在柜台咨询。",
    outsideVic: "该地址不在维多利亚州。",
  },
  vi: {
    welcome: "Chào mừng quý khách",
    title: "Thông tin của bạn",
    intro: "Chỉ cần điền một lần. Bạn sẽ nhận được một mã ngắn — đưa mã này ở quầy hoặc đọc qua điện thoại và chúng tôi sẽ có sẵn mọi thứ.",
    language: "Ngôn ngữ",
    name: "Họ và tên",
    phone: "Số điện thoại di động",
    email: "Email",
    business: "Thông tin doanh nghiệp",
    company: "Tên doanh nghiệp",
    tradingAs: "Tên giao dịch (nếu khác)",
    abn: "ABN",
    address: "Địa chỉ giao hàng",
    street: "Số nhà và tên đường",
    suburb: "Khu vực (suburb) hoặc mã bưu điện",
    notes: "Điều gì khác chúng tôi nên biết",
    kind: "Tôi đặt hàng với tư cách",
    person: "Cá nhân",
    forBusiness: "Doanh nghiệp",
    submit: "Gửi",
    sending: "Đang gửi…",
    required: "Vui lòng cho biết tên của bạn và số điện thoại hoặc email.",
    failed: "Gửi không thành công. Vui lòng thử lại hoặc hỏi tại quầy.",
    thanks: "Cảm ơn bạn",
    yourCode: "Mã của bạn",
    showCode: "Đưa mã này ở quầy hoặc đọc qua điện thoại, chúng tôi sẽ có sẵn thông tin của bạn.",
    another: "Điền thêm một phiếu khác",
    optional: "không bắt buộc",
    next: "Tiếp tục",
    back: "Quay lại",
    step: "Bước {n} / {m}",
    streetHint: "Nhập tên đường và chọn từ danh sách",
    suburbHint: "ví dụ Surrey Hills hoặc 3127",
    notesHint: "Mã cổng, chỗ đổ hàng, người liên hệ",
    deliverYes: "Chúng tôi giao hàng đến {s}.",
    deliverNo: "{s} nằm ngoài khu vực giao hàng. Bạn vẫn có thể đặt hàng và tự đến lấy, hoặc hỏi tại quầy.",
    outsideVic: "Địa chỉ này nằm ngoài bang Victoria.",
  },
  el: {
    welcome: "Καλώς ήρθατε",
    title: "Τα στοιχεία σας",
    intro: "Συμπληρώστε το μία φορά. Θα λάβετε έναν σύντομο κωδικό — δείξτε τον στο ταμείο ή πείτε τον στο τηλέφωνο και θα έχουμε όλα έτοιμα.",
    language: "Γλώσσα",
    name: "Το όνομά σας",
    phone: "Κινητό τηλέφωνο",
    email: "Email",
    business: "Στοιχεία επιχείρησης",
    company: "Επωνυμία επιχείρησης",
    tradingAs: "Εμπορική ονομασία (αν διαφέρει)",
    abn: "ABN",
    address: "Διεύθυνση παράδοσης",
    street: "Οδός και αριθμός",
    suburb: "Προάστιο ή ταχυδρομικός κώδικας",
    notes: "Κάτι άλλο που πρέπει να γνωρίζουμε",
    kind: "Παραγγέλνω ως",
    person: "Ιδιώτης",
    forBusiness: "Επιχείρηση",
    submit: "Αποστολή",
    sending: "Αποστολή…",
    required: "Παρακαλούμε δώστε το όνομά σας και ένα τηλέφωνο ή email.",
    failed: "Δεν στάλθηκε. Δοκιμάστε ξανά ή ρωτήστε στο ταμείο.",
    thanks: "Ευχαριστούμε",
    yourCode: "Ο κωδικός σας",
    showCode: "Δείξτε αυτόν τον κωδικό στο ταμείο ή πείτε τον στο τηλέφωνο και θα έχουμε τα στοιχεία σας έτοιμα.",
    another: "Συμπλήρωση άλλης φόρμας",
    optional: "προαιρετικό",
    next: "Επόμενο",
    back: "Πίσω",
    step: "Βήμα {n} από {m}",
    streetHint: "Πληκτρολογήστε την οδό και επιλέξτε από τη λίστα",
    suburbHint: "π.χ. Surrey Hills ή 3127",
    notesHint: "Κωδικοί πόρτας, πού να αφήσουμε, ποιον να καλέσουμε",
    deliverYes: "Παραδίδουμε στο {s}.",
    deliverNo: "Το {s} είναι εκτός περιοχής παράδοσης. Μπορείτε να παραγγείλετε για παραλαβή ή να ρωτήσετε στο ταμείο.",
    outsideVic: "Η διεύθυνση είναι εκτός Βικτώριας.",
  },
  it: {
    welcome: "Benvenuti",
    title: "I tuoi dati",
    intro: "Compila una sola volta. Riceverai un codice breve: mostralo al banco o leggilo al telefono e avremo già tutto pronto.",
    language: "Lingua",
    name: "Nome e cognome",
    phone: "Cellulare",
    email: "Email",
    business: "Dati dell'azienda",
    company: "Nome dell'azienda",
    tradingAs: "Nome commerciale (se diverso)",
    abn: "ABN",
    address: "Indirizzo di consegna",
    street: "Via e numero civico",
    suburb: "Sobborgo o codice postale",
    notes: "Altro che dovremmo sapere",
    kind: "Ordino come",
    person: "Privato",
    forBusiness: "Azienda",
    submit: "Invia",
    sending: "Invio in corso…",
    required: "Indica il tuo nome e un numero di telefono o un'email.",
    failed: "Invio non riuscito. Riprova o chiedi al banco.",
    thanks: "Grazie",
    yourCode: "Il tuo codice",
    showCode: "Mostra questo codice al banco o leggilo al telefono e avremo i tuoi dati pronti.",
    another: "Compila un altro modulo",
    optional: "facoltativo",
    next: "Avanti",
    back: "Indietro",
    step: "Passo {n} di {m}",
    streetHint: "Scrivi la via e scegli dall'elenco",
    suburbHint: "es. Surrey Hills o 3127",
    notesHint: "Codici cancello, dove scaricare, chi chiamare",
    deliverYes: "Consegniamo a {s}.",
    deliverNo: "{s} è fuori dalla nostra zona di consegna. Puoi comunque ordinare con ritiro, o chiedere al banco.",
    outsideVic: "Quell'indirizzo è fuori dal Victoria.",
  },
  ar: {
    welcome: "أهلاً وسهلاً",
    title: "بياناتك",
    intro: "املأ هذا النموذج مرة واحدة. ستحصل على رمز قصير — أظهره عند المنضدة أو اقرأه عبر الهاتف وسيكون كل شيء جاهزاً.",
    language: "اللغة",
    name: "اسمك",
    phone: "رقم الجوال",
    email: "البريد الإلكتروني",
    business: "بيانات الشركة",
    company: "اسم الشركة",
    tradingAs: "الاسم التجاري (إن اختلف)",
    abn: "رقم ABN",
    address: "عنوان التوصيل",
    street: "الشارع ورقم المبنى",
    suburb: "الضاحية أو الرمز البريدي",
    notes: "أي شيء آخر يجب أن نعرفه",
    kind: "أطلب بصفتي",
    person: "شخصياً",
    forBusiness: "شركة",
    submit: "إرسال",
    sending: "جارٍ الإرسال…",
    required: "يرجى كتابة اسمك ورقم هاتف أو بريد إلكتروني.",
    failed: "لم يتم الإرسال. حاول مرة أخرى أو اسأل عند المنضدة.",
    thanks: "شكراً لك",
    yourCode: "رمزك",
    showCode: "أظهر هذا الرمز عند المنضدة أو اقرأه عبر الهاتف وستكون بياناتك جاهزة.",
    another: "تعبئة نموذج آخر",
    optional: "اختياري",
    next: "التالي",
    back: "رجوع",
    step: "الخطوة {n} من {m}",
    streetHint: "اكتب اسم الشارع واختره من القائمة",
    suburbHint: "مثال Surrey Hills أو 3127",
    notesHint: "رمز البوابة، مكان التفريغ، من نتصل به",
    deliverYes: "نقوم بالتوصيل إلى {s}.",
    deliverNo: "{s} خارج منطقة التوصيل. يمكنك الطلب مع الاستلام من المحل أو السؤال عند المنضدة.",
    outsideVic: "هذا العنوان خارج ولاية فيكتوريا.",
  },
  hi: {
    welcome: "स्वागत है",
    title: "आपकी जानकारी",
    intro: "इसे एक बार भरें। आपको एक छोटा कोड मिलेगा — काउंटर पर दिखाएँ या फ़ोन पर बताएँ, और सब कुछ तैयार मिलेगा।",
    language: "भाषा",
    name: "आपका नाम",
    phone: "मोबाइल नंबर",
    email: "ईमेल",
    business: "व्यवसाय की जानकारी",
    company: "व्यवसाय का नाम",
    tradingAs: "व्यापारिक नाम (यदि अलग हो)",
    abn: "ABN",
    address: "डिलीवरी का पता",
    street: "सड़क का पता",
    suburb: "उपनगर या पिन कोड",
    notes: "और कुछ जो हमें पता होना चाहिए",
    kind: "मैं ऑर्डर कर रहा/रही हूँ",
    person: "अपने लिए",
    forBusiness: "व्यवसाय के लिए",
    submit: "भेजें",
    sending: "भेजा जा रहा है…",
    required: "कृपया अपना नाम और फ़ोन नंबर या ईमेल दें।",
    failed: "भेजा नहीं जा सका। कृपया फिर से कोशिश करें या काउंटर पर पूछें।",
    thanks: "धन्यवाद",
    yourCode: "आपका कोड",
    showCode: "यह कोड काउंटर पर दिखाएँ या फ़ोन पर बताएँ, और आपकी जानकारी तैयार मिलेगी।",
    another: "एक और फ़ॉर्म भरें",
    optional: "वैकल्पिक",
    next: "आगे",
    back: "पीछे",
    step: "चरण {n} / {m}",
    streetHint: "अपनी सड़क टाइप करें और सूची से चुनें",
    suburbHint: "जैसे Surrey Hills या 3127",
    notesHint: "गेट कोड, कहाँ उतारें, किसे फ़ोन करें",
    deliverYes: "हम {s} तक डिलीवरी करते हैं।",
    deliverNo: "{s} हमारे डिलीवरी क्षेत्र से बाहर है। आप पिकअप के लिए ऑर्डर कर सकते हैं, या काउंटर पर पूछें।",
    outsideVic: "यह पता विक्टोरिया से बाहर है।",
  },
};

const showCode = (c: string) => `${c.slice(0, 3)}-${c.slice(3)}`;

export default function Intake() {
  /* Language first, then the form, then the code. */
  const [stage, setStage] = useState<"language" | "form" | "done">("language");
  const [lang, setLang] = useState<Lang>("en");
  const t = T[lang];
  const rtl = !!LANGS.find((l) => l.id === lang)?.rtl;
  const [yard, setYard] = useState<string>(YARD_NAME);
  const [f, setF] = useState({ name: "", phone: "", email: "", company: "", tradingAs: "", abn: "", street: "", suburb: "", notes: "", kind: "person" as "person" | "company" });
  const patch = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"" | "required" | "failed">("");
  const [code, setCode] = useState<string | null>(null);
  /* The form is a survey (one question group a screen, nothing to scroll on
     a counter tablet): who, ordering as, the business if it is one, where
     deliveries go. The business screen only exists once "A business" is
     picked, which is what the old form left people guessing at. */
  const [step, setStep] = useState(0);
  const [chosen, setChosen] = useState(false);
  const steps = useMemo<("who" | "kind" | "business" | "where")[]>(
    () => (f.kind === "company" ? ["who", "kind", "business", "where"] : ["who", "kind", "where"]),
    [f.kind]
  );
  const current = steps[Math.min(step, steps.length - 1)];
  const stepOk = (k: typeof current) =>
    k === "who" ? !!f.name.trim() && (!!f.phone.trim() || !!f.email.trim()) : k === "business" ? !!f.company.trim() : true;

  /* The delivery area is the suburb rate list. The tablet reads names and
     postcodes only, to say up front whether the yard delivers there. */
  const [area, setArea] = useState<{ name: string; postcode: string }[]>([]);
  useEffect(() => {
    void supabase
      .from("suburbs")
      .select("name,postcode")
      .eq("active", true)
      .then(({ data }) => setArea(((data as any[]) || []).map((r) => ({ name: String(r.name), postcode: String(r.postcode || "") }))));
  }, []);
  const [outside, setOutside] = useState(false);
  const areaCheck = useMemo<{ ok: boolean; label: string } | null>(() => {
    const typed = f.suburb.trim();
    if (!typed || area.length === 0) return null;
    const pc = (typed.match(/\b(\d{4})\b/) || [])[1];
    const name = typed.replace(/\b\d{4}\b/, "").replace(/,?\s*(VIC|Victoria)\b.*$/i, "").trim().toLowerCase();
    const hit = area.find((a) => (name && a.name.toLowerCase() === name) || (pc && a.postcode === pc && (!name || a.name.toLowerCase() === name)));
    if (hit) return { ok: true, label: hit.name };
    if (name.length < 3 && !pc) return null;
    const shown = typed.replace(/\b\d{4}\b/, "").replace(/,?\s*(VIC|Victoria)\b.*$/i, "").replace(/,\s*$/, "").trim();
    return { ok: false, label: shown || typed };
  }, [f.suburb, area]);

  useEffect(() => {
    void supabase
      .from("business_settings")
      .select("name")
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setYard((data as any)?.name || YARD_NAME));
  }, []);

  /* The business screen only exists for a business, so its check only
     applies to one; a person with an empty business name is complete. */
  const complete = useMemo(() => stepOk("who") && (f.kind !== "company" || stepOk("business")), [f]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (busy) return;
    if (!complete) return setError("required");
    setBusy(true);
    setError("");
    const { data, error: err } = await supabase.rpc("submit_intake", {
      p: {
        name: f.name,
        phone: f.phone,
        email: f.email,
        company: f.kind === "company" ? f.company : "",
        trading_as: f.tradingAs,
        abn: f.abn,
        street: f.street,
        suburb: f.suburb,
        notes: f.notes,
        kind: f.kind,
        language: lang,
      },
    });
    setBusy(false);
    if (err || !data) return setError("failed");
    setCode(String(data));
    setStage("done");
  };

  const reset = () => {
    setF({ name: "", phone: "", email: "", company: "", tradingAs: "", abn: "", street: "", suburb: "", notes: "", kind: "person" });
    setCode(null);
    setError("");
    setStep(0);
    setChosen(false);
    setStage("language");
  };

  useEffect(() => {
    if (stage !== "done") return;
    const id = setTimeout(reset, KIOSK_RESET_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  const pick = (id: Lang) => {
    setLang(id);
    setError("");
    setStep(0);
    setChosen(false);
    setStage("form");
    window.scrollTo(0, 0);
  };

  const opt = (label: string) => `${label} (${t.optional})`;
  const next = () => {
    if (!stepOk(current)) return setError("required");
    setError("");
    if (step >= steps.length - 1) return void submit();
    setStep(step + 1);
  };
  const back = () => {
    setError("");
    if (step === 0) return setStage("language");
    setStep(step - 1);
  };
  const pickKind = (k: "person" | "company") => {
    patch({ kind: k });
    setChosen(true);
    setError("");
    setStep(step + 1);
  };
  const stepLabel = t.step.replace("{n}", String(step + 1)).replace("{m}", String(steps.length));
  const inputStyle = { fontSize: 18 } as React.CSSProperties;

  return (
    <div
      data-theme="light"
      data-intake=""
      dir={rtl ? "rtl" : "ltr"}
      style={{ ...BRAND, position: "relative", width: "100%", minHeight: "100vh", background: "var(--bg-app)", color: "var(--text-body)", fontFamily: "Inter, system-ui, sans-serif", fontSize: 15, display: "flex", flexDirection: "column", alignItems: "center", padding: "0 16px 48px" }}
    >
      {/* A band of the yard's green across the top, like the stripe on their invoice. */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 6, background: PALM_GREEN }} />
      <div style={{ width: "100%", maxWidth: 520, display: "flex", flexDirection: "column", gap: 16, paddingTop: 28 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <img src={PALM_LOGO_PNG} alt="" style={{ height: 44, width: 44, objectFit: "contain" }} />
            <div>
              <div style={{ fontSize: 17, fontWeight: 700, color: "var(--text-primary)", letterSpacing: "-.01em" }}>{yard}</div>
              <div style={{ fontSize: 12, color: "var(--text-faint)" }}>682 Canterbury Road, Surrey Hills</div>
            </div>
          </div>
          {stage === "form" && (
            <button
              type="button"
              onClick={() => setStage("language")}
              style={{ cursor: "pointer", font: "inherit", fontSize: 13, padding: "6px 12px", borderRadius: 8, border: "1px solid var(--border-default)", background: "var(--surface-raised)", color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <Icon name="arrow-left" size={13} />
              {t.language}: {LANGS.find((l) => l.id === lang)?.label}
            </button>
          )}
        </div>

        {stage === "language" ? (
          <Card padding="default">
            <div style={{ display: "flex", flexDirection: "column", gap: 18, padding: "8px 0" }}>
              <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                <img src={PALM_LOGO_PNG} alt="" style={{ height: 72, width: 72, objectFit: "contain" }} />
                <div style={{ fontSize: 26, fontWeight: 700, color: "var(--text-primary)", letterSpacing: "-.02em", lineHeight: 1.2 }}>
                  {T.en.welcome} to {yard}
                </div>
                <div style={{ fontSize: 14, color: "var(--text-muted)", maxWidth: 400, textWrap: "pretty" as any }}>
                  New here? Tell us who you are and where to deliver, and we will have it ready at the counter and on the phone.
                </div>
              </div>
              <div style={{ height: 1, background: "var(--border-subtle)" }} />
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 18, fontWeight: 600, color: "var(--text-primary)" }}>{LANGS[0].choose}</div>
                <div style={{ fontSize: 13, color: "var(--text-faint)", marginTop: 6, lineHeight: 1.7, textWrap: "pretty" as any }}>
                  {LANGS.slice(1).map((l) => l.choose).join(" · ")}
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
                {LANGS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    lang={l.id}
                    onClick={() => pick(l.id)}
                    style={{ cursor: "pointer", font: "inherit", fontSize: 18, fontWeight: 600, padding: "22px 10px", borderRadius: 12, border: "1.5px solid var(--border-default)", background: "#ffffff", color: "var(--text-primary)", boxShadow: "0 1px 2px rgba(13,20,36,.05)" }}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        ) : stage === "done" && code ? (
          <Card padding="default">
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center", padding: "12px 0" }}>
              <div style={{ width: 56, height: 56, borderRadius: 28, background: "var(--feedback-success-bg)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Icon name="check" size={28} color="var(--feedback-success)" />
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)" }}>{t.thanks}</div>
              <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{t.yourCode}</div>
              <div className="tabular" style={{ fontSize: 44, fontWeight: 700, letterSpacing: ".12em", color: "var(--brand-primary)", fontFamily: "'JetBrains Mono', monospace" }} aria-label={t.yourCode}>
                {showCode(code)}
              </div>
              <div style={{ fontSize: 14, color: "var(--text-muted)", maxWidth: 380, textWrap: "pretty" as any }}>{t.showCode}</div>
              <Button variant="outline" size="md" onClick={reset}>
                {t.another}
              </Button>
            </div>
          </Card>
        ) : (
          <Card padding="default">
            <div style={{ display: "flex", flexDirection: "column", gap: 18, minHeight: 380 }}>
              {/* Step counter and a bar that fills as they go. */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".1em", color: "var(--brand-primary)" }}>{stepLabel}</div>
                  {step === 0 && <div style={{ fontSize: 12, color: "var(--text-faint)" }}>{t.welcome}</div>}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  {steps.map((k, i) => (
                    <div key={k} style={{ flex: 1, height: 5, borderRadius: 3, background: i <= step ? "var(--brand-primary)" : "var(--border-default)", transition: "background .2s" }} />
                  ))}
                </div>
              </div>

              {current === "who" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div>
                    <div style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)", letterSpacing: "-.01em" }}>{t.title}</div>
                    <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 4, textWrap: "pretty" as any }}>{t.intro}</div>
                  </div>
                  <Input size="lg" label={t.name} value={f.name} onChange={(e: any) => patch({ name: e.target.value })} autoComplete="off" autoFocus style={inputStyle} />
                  <Input size="lg" label={t.phone} type="tel" value={f.phone} onChange={(e: any) => patch({ phone: e.target.value })} autoComplete="off" style={inputStyle} />
                  <Input size="lg" label={opt(t.email)} type="email" value={f.email} onChange={(e: any) => patch({ email: e.target.value })} autoComplete="off" style={inputStyle} />
                </div>
              )}

              {current === "kind" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)", letterSpacing: "-.01em" }}>{t.kind}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
                    {(["person", "company"] as const).map((k) => {
                      const on = chosen && f.kind === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => pickKind(k)}
                          aria-pressed={on}
                          style={{
                            cursor: "pointer",
                            font: "inherit",
                            fontSize: 19,
                            fontWeight: 600,
                            padding: "34px 14px",
                            borderRadius: 14,
                            border: `2px solid ${on ? "var(--brand-primary)" : "var(--border-default)"}`,
                            background: on ? "var(--om-chip-active-bg)" : "#ffffff",
                            color: "var(--text-primary)",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 12,
                            boxShadow: "0 1px 2px rgba(13,20,36,.05)",
                          }}
                        >
                          <Icon name={k === "person" ? "user" : "building-2"} size={30} color="var(--brand-primary)" />
                          {k === "person" ? t.person : t.forBusiness}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {current === "business" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)", letterSpacing: "-.01em" }}>{t.business}</div>
                  <Input size="lg" label={t.company} value={f.company} onChange={(e: any) => patch({ company: e.target.value })} autoComplete="off" autoFocus style={inputStyle} />
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10 }}>
                    <Input size="lg" label={opt(t.tradingAs)} value={f.tradingAs} onChange={(e: any) => patch({ tradingAs: e.target.value })} style={inputStyle} />
                    <Input size="lg" label={opt(t.abn)} value={f.abn} onChange={(e: any) => patch({ abn: e.target.value })} inputMode="numeric" style={inputStyle} />
                  </div>
                </div>
              )}

              {current === "where" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)", letterSpacing: "-.01em" }}>{t.address}</div>
                  <StreetField
                    label={opt(t.street)}
                    placeholder={t.streetHint}
                    value={f.street}
                    onChange={(v) => {
                      setOutside(false);
                      patch({ street: v });
                    }}
                    onPlace={(street, suburb, inVic) => {
                      setOutside(!inVic);
                      patch({ street, suburb: inVic ? suburb : f.suburb });
                    }}
                    style={inputStyle}
                  />
                  {outside && <div style={{ fontSize: 13, color: "var(--feedback-danger)", marginTop: -6 }}>{t.outsideVic}</div>}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <Input size="lg" label={opt(t.suburb)} placeholder={t.suburbHint} value={f.suburb} onChange={(e: any) => patch({ suburb: e.target.value })} autoComplete="off" style={inputStyle} />
                    {areaCheck && (
                      <div
                        role="status"
                        style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, lineHeight: 1.45, color: areaCheck.ok ? "var(--feedback-success)" : "#8a5a0b", textWrap: "pretty" as any }}
                      >
                        <Icon name={areaCheck.ok ? "check" : "triangle-alert"} size={14} />
                        <span>{(areaCheck.ok ? t.deliverYes : t.deliverNo).replace("{s}", areaCheck.label)}</span>
                      </div>
                    )}
                  </div>
                  <Textarea size="md" label={opt(t.notes)} placeholder={t.notesHint} value={f.notes} onChange={(v: any) => patch({ notes: typeof v === "string" ? v : v.target.value })} rows={2} />
                </div>
              )}

              {error && <div style={{ fontSize: 13, color: "var(--feedback-danger)", textWrap: "pretty" as any }}>{error === "required" ? t.required : t.failed}</div>}

              <div style={{ display: "flex", gap: 10, marginTop: "auto", paddingTop: 6 }}>
                <Button variant="outline" size="lg" iconLeft={rtl ? "arrow-right" : "arrow-left"} onClick={back} disabled={busy}>
                  {t.back}
                </Button>
                {current !== "kind" && (
                  <div style={{ flex: 1 }}>
                    <Button variant="primary" size="lg" fullWidth loading={busy} onClick={next}>
                      {busy ? t.sending : current === "where" ? t.submit : t.next}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

/* The street, with Google's suggestions underneath (Victoria only) in a list
   drawn by the page, so the browser's own saved-address popup — which offers
   whatever the last person typed into any website — stays out of the way.
   A pick fills the street and the suburb; both stay editable. Without a
   Google key it is a plain text field. */
function StreetField({
  label,
  placeholder,
  value,
  onChange,
  onPlace,
  style,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  onPlace: (street: string, suburb: string, inVic: boolean) => void;
  style?: React.CSSProperties;
}) {
  const [items, setItems] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState("");
  useEffect(() => {
    if (!hasPlacesKey() || !open || value === picked) return;
    const text = value.trim();
    if (text.length < 3) {
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      /* The request is boxed to Victoria already; the box is a rectangle,
         so a border town can slip in. Google names the state in the
         second line, and anything not VIC is dropped here. */
      fetchSuggestions(text, ctrl.signal)
        .then((xs) => setItems(xs.filter((x) => /\bVIC\b/.test(x.secondary)).slice(0, 5)))
        .catch(() => setItems([]));
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value, open, picked]);

  const choose = async (pl: PlaceSuggestion) => {
    setOpen(false);
    setItems([]);
    setActive(-1);
    const r = await fetchPlace(pl.placeId).catch(() => null);
    const street = r?.street || pl.main;
    const suburb = r ? [r.suburbName, r.postcode].filter(Boolean).join(" ") : pl.secondary.replace(/\s*VIC.*$/i, "");
    const inVic = r ? !r.state || r.state.toUpperCase() === "VIC" : true;
    setPicked(street);
    onPlace(street, suburb, inVic);
  };

  const shown = open && items.length > 0;
  return (
    <div
      style={{ position: "relative" }}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={() => setTimeout(() => setOpen(false), 150)}
    >
      <Input
        size="lg"
        label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e: any) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e: any) => {
          if (!shown) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(items.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            void choose(items[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        autoComplete="off"
        autoFocus
        role="combobox"
        aria-expanded={shown}
        style={style}
      />
      {shown && (
        <div
          role="listbox"
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            zIndex: 20,
            marginTop: 6,
            background: "#ffffff",
            border: "1px solid var(--border-default)",
            borderRadius: 12,
            boxShadow: "0 12px 32px rgba(13,20,36,.14)",
            overflow: "hidden",
          }}
        >
          {items.map((it, i) => (
            <div
              key={it.placeId}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                void choose(it);
              }}
              onMouseEnter={() => setActive(i)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "12px 14px",
                cursor: "pointer",
                background: i === active ? "var(--surface-active)" : "transparent",
                borderTop: i ? "1px solid var(--border-subtle)" : "none",
              }}
            >
              <Icon name="map-pin" size={16} color="var(--brand-primary)" />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 600, color: "var(--text-primary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.main}</div>
                <div style={{ fontSize: 13, color: "var(--text-muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.secondary}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
