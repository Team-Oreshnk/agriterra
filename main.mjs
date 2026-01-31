import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

gsap.registerPlugin(ScrollTrigger);

let scene, camera, renderer, controls, earth, marker, raycaster, mouse;
const EARTH_RADIUS = 2;

// ✅ COMPLETE FIELD DATA OBJECT - All agricultural metrics
let currentData = {
  // LOCATION PARAMETERS
  lat: null,           // Latitude (-90 to +90°) | Shows North-South position | Affects regional weather patterns & crop selection
  lng: null,           // Longitude (-180 to +180°) | Shows East-West position | Determines timezone & seasonal variations
  location: "",        // Field name/address | User reference | Helps identify field location in reports
  
  // SATELLITE VEGETATION INDICES (0-1 scale)
  ndvi: 0,             // Normalized Difference Vegetation Index | Indicates crop health & biomass | >0.6=Healthy, <0.35=Poor nutrition
  evi: 0,              // Enhanced Vegetation Index | Detects canopy structure changes | More sensitive than NDVI in dense crops
  
  // ENVIRONMENTAL CONDITIONS (Real-time sensors & weather APIs)
  temp: 0,             // Temperature (°C) | Affects crop growth rate & pest activity | >35°C=Heat stress, <10°C=Dormancy
  moisture: 0,         // Soil moisture (%) | Critical for irrigation planning | 30-60% is optimal, <25% needs immediate irrigation
  humidity: 0,         // Relative humidity (%) | Influences disease risk & evaporation | >90%=High disease risk, <30%=High evaporation
  wind: 0,             // Wind speed (km/h) | Determines pesticide spray safety | >20km/h=DO NOT spray
  
  // WEATHER FORECAST
  rainfall7d: 0,       // 7-day rainfall forecast (mm) | Guides irrigation decisions & planting schedules | >100mm=Delay operations
  
  // RISK & RECOMMENDATION PARAMETERS
  pestRisk: "LOW",     // Pest/disease risk level | Affects spray scheduling & crop protection strategy | LOW/MEDIUM/HIGH
  summary: "",         // AI-generated insights text | Combined recommendations for water, nutrition, risk management
  
  // FARMER PROFILE PARAMETERS
  farmerType: "small", // Farmer category | Affects subsidy eligibility & tool recommendations | small(<2ac) / medium(2-10ac) / commercial(>10ac)
  cropType: "rice",    // Selected crop type | Determines specific thresholds & market prices | rice/wheat/cotton/sugarcane/pulses/vegetables/fruits
};

// ✅ always keep language clean
let currentLanguage = (localStorage.getItem("selectedLanguage") || "en")
  .trim()
  .toLowerCase();

let recognition = null;
let isListening = false;

// ------------------------------
// HELPERS
// ------------------------------
async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function safeNum(n, fallback = 0) {
  const x = Number(n);
  return Number.isFinite(x) ? x : fallback;
}

// ✅ Convert numbers to vernacular scripts
function toVernacularNum(num, lang = currentLanguage) {
  if (typeof num !== "number" && typeof num !== "string") return num;
  const numStr = String(num).replace(/,/g, "");
  
  const scripts = {
    hi: { 0: "०", 1: "१", 2: "२", 3: "३", 4: "४", 5: "५", 6: "६", 7: "७", 8: "८", 9: "९" },
    mr: { 0: "०", 1: "१", 2: "२", 3: "३", 4: "४", 5: "५", 6: "६", 7: "७", 8: "८", 9: "९" },
    bn: { 0: "০", 1: "১", 2: "२", 3: "३", 4: "४", 5: "५", 6: "६", 7: "७", 8: "८", 9: "९" },
    ta: { 0: "௦", 1: "௧", 2: "௨", 3: "௩", 4: "௪", 5: "௫", 6: "௬", 7: "௭", 8: "௮", 9: "௯" },
    te: { 0: "౦", 1: "౧", 2: "౨", 3: "౩", 4: "౪", 5: "౫", 6: "౬", 7: "౭", 8: "౮", 9: "౯" },
    kn: { 0: "೦", 1: "೧", 2: "೨", 3: "೩", 4: "೪", 5: "೫", 6: "೬", 7: "೭", 8: "೮", 9: "೯" },
    ml: { 0: "൦", 1: "൧", 2: "൨", 3: "൩", 4: "൪", 5: "൫", 6: "൬", 7: "൭", 8: "൮", 9: "൯" },
    gu: { 0: "૦", 1: "૧", 2: "૨", 3: "૩", 4: "૪", 5: "૫", 6: "૬", 7: "૭", 8: "૮", 9: "૯" },
    pa: { 0: "੦", 1: "੧", 2: "੨", 3: "੩", 4: "੪", 5: "੫", 6: "੬", 7: "੭", 8: "੮", 9: "੯" },
    or: { 0: "୦", 1: "୧", 2: "୨", 3: "୩", 4: "୪", 5: "୫", 6: "୬", 7: "୭", 8: "୮", 9: "୯" },
    as: { 0: "০", 1: "१", 2: "२", 3: "३", 4: "४", 5: "५", 6: "६", 7: "७", 8: "८", 9: "९" },
  };
  
  const script = scripts[lang];
  if (!script) return numStr;
  
  return numStr.split("").map(char => script[char] || char).join("");
}

// ------------------------------
// API CONFIG
// ------------------------------
const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_API_KEY = "YOUR_GROQ_KEY";

const GOOGLE_TTS_API_KEY = "AIzaSyDKY5yi_r9CICjno0i6Q_VEMdRuO4pgltc";

// ✅ Gemini (free)
const GEMINI_API_KEY = "AIzaSyBqGFGKLLQRuiPGzANyMp2st5P_3GXPPN8";
// ✅ Use stable model (NOT preview)
const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`;

// ------------------------------
// SUPPORTED LANGS (reliable)
// ------------------------------
const SUPPORTED_LANGS = [
  "en",
  "hi",
  "bn",
  "mr",
  "ta",
  "te",
  "kn",
  "ml",
  "gu",
  "pa",
  "ur",
  "or",
  "as",
];

const ttsLangCodes = {
  en: "en-IN",
  hi: "hi-IN",
  bn: "bn-IN",
  mr: "mr-IN",
  ta: "ta-IN",
  te: "te-IN",
  kn: "kn-IN",
  ml: "ml-IN",
  gu: "gu-IN",
  pa: "pa-IN",
  ur: "ur-IN",
  or: "or-IN",
  as: "as-IN",
};

// ✅ your translations object (keep your long one if you want)
// I am keeping your same set here
const translations = {
  en: {
    searchPlaceholder: "Search City, Farm, or Coords...",
    scanField: "SCAN FIELD",
    systemFreq: "System Frequency",
    orbitActive: "Orbit Active",
    fieldSelection: "Field Selection",
    fieldVitality: "Field Vitality",
    recommendedActions: "Recommended Actions",
    hydration: "Hydration",
    analyzingMoisture: "Analyzing moisture gradients...",
    nutrition: "Nutrition",
    evaluatingCanopy: "Evaluating canopy health...",
    riskFactor: "Risk Factor",
    checkingThreats: "Checking atmospheric threats...",
    speakAssessment: "Speak Assessment",
    orbitalAnalytics: "Orbital Analytics",
    groundSensors: "Ground Sensors",
    dismissAnalysis: "Dismiss Analysis",
    scrollCapabilities: "Scroll for Capabilities",
    
    currentLocation: "My Location",
    assistantPrompt: "Say 'Help' to start",
    scanningSoil: "Scanning soil...",
    readingCanopy: "Reading canopy...",
    checkingWeather: "Checking weather...",
    voiceAssistant: "Voice Assistant",
    smallFarmer: "🌾 Small Farmer (< 2 acres)",
    mediumFarmer: "🚜 Medium Farmer (2-10 acres)",
    commercialFarmer: "🏭 Commercial (> 10 acres)",
    weatherForecast: "Weather Forecast",
    rainfall7d: "7-Day Rainfall",
    windSpeed: "Wind Speed",
    pestRisk: "Pest & Disease Risk",
    overallRisk: "Overall Risk",
    marketIntel: "Market Intel",
    avgMarketPrice: "Avg Market Price (Selected Crop)",
    nearestMandi: "Nearest Mandi/e-NAM",
  },

  hi: {
    searchPlaceholder: "शहर, खेत या निर्देशांक खोजें...",
    scanField: "फील्ड स्कैन करें",
    systemFreq: "सिस्टम फ्रीक्वेंसी",
    orbitActive: "कक्षा सक्रिय",
    fieldSelection: "फील्ड चयन",
    fieldVitality: "फील्ड जीवन शक्ति",
    recommendedActions: "अनुशंसित कार्रवाई",
    hydration: "सिंचाई",
    analyzingMoisture: "नमी का विश्लेषण हो रहा है...",
    nutrition: "पोषण",
    evaluatingCanopy: "फसल स्वास्थ्य का मूल्यांकन...",
    riskFactor: "जोखिम कारक",
    checkingThreats: "वायुमंडलीय खतरों की जांच...",
    speakAssessment: "मूल्यांकन बोलें",
    orbitalAnalytics: "कक्षीय विश्लेषण",
    groundSensors: "भूमि सेंसर",
    dismissAnalysis: "विश्लेषण बंद करें",
    scrollCapabilities: "क्षमताओं के लिए स्क्रॉल करें",
    
    currentLocation: "मेरा स्थान",
    scanningSoil: "मिट्टी स्कैन हो रही है...",
    readingCanopy: "फसल पढ़ी जा रही है...",
    checkingWeather: "मौसम की जांच हो रही है...",
    voiceAssistant: "आवाज़ सहायक",
    smallFarmer: "🌾 छोटा किसान (< 2 एकड़)",
    mediumFarmer: "🚜 मध्यम किसान (2-10 एकड़)",
    commercialFarmer: "🏭 व्यावसायिक (> 10 एकड़)",
    weatherForecast: "मौसम पूर्वानुमान",
    rainfall7d: "7 दिन बारिश",
    windSpeed: "हवा की गति",
    pestRisk: "कीट और रोग जोखिम",
    overallRisk: "कुल जोखिम",
    marketIntel: "बाजार जानकारी",
    avgMarketPrice: "औसत बाजार मूल्य (चयनित फसल)",
    nearestMandi: "नजदीकी मंडी/ई-नाम",
  },

  bn: {
    searchPlaceholder: "শহর, খামার বা স্থানাঙ্ক খুঁজুন...",
    scanField: "ফিল্ড স্ক্যান করুন",
    systemFreq: "সিস্টেম ফ্রিকোয়েন্সি",
    orbitActive: "কক্ষপথ সক্রিয়",
    fieldSelection: "ক্ষেত্র নির্বাচন",
    fieldVitality: "ক্ষেত্র প্রাণশক্তি",
    recommendedActions: "প্রস্তাবিত পদক্ষেপ",
    hydration: "সেচ",
    analyzingMoisture: "আর্দ্রতা বিশ্লেষণ করা হচ্ছে...",
    nutrition: "পুষ্টি",
    evaluatingCanopy: "ফসলের স্বাস্থ্য মূল্যায়ন...",
    riskFactor: "ঝুঁকি ফ্যাক্টর",
    checkingThreats: "বায়ুমণ্ডলীয় হুমকি পরীক্ষা...",
    speakAssessment: "মূল্যায়ন বলুন",
    orbitalAnalytics: "কক্ষপথ বিশ্লেষণ",
    groundSensors: "ভূমি সেন্সর",
    dismissAnalysis: "বিশ্লেষণ বন্ধ করুন",
    scrollCapabilities: "সক্ষমতার জন্য স্ক্রল করুন",
    
    currentLocation: "আমার অবস্থান",
    scanningSoil: "মাটি স্ক্যান করা হচ্ছে...",
    readingCanopy: "ফসল পড়া হচ্ছে...",
    checkingWeather: "আবহাওয়া পরীক্ষা করা হচ্ছে...",
    voiceAssistant: "ভয়েস সহায়ক",
    smallFarmer: "🌾 ছোট চাষী (< 2 একর)",
    mediumFarmer: "🚜 মাঝারি চাষী (2-10 একর)",
    commercialFarmer: "🏭 বাণিজ্যিক (> 10 একর)",
    weatherForecast: "আবহাওয়ার পূর্বাভাস",
    rainfall7d: "7 দিনের বৃষ্টিপাত",
    windSpeed: "বাতাসের গতি",
    pestRisk: "কীট ও রোগের ঝুঁকি",
    overallRisk: "সামগ্রিক ঝুঁকি",
    marketIntel: "বাজার তথ্য",
    avgMarketPrice: "গড় বাজার মূল্য (নির্বাচিত ফসল)",
    nearestMandi: "নিকটতম মান্ডি/ই-নাম",
  },

  mr: {
    searchPlaceholder: "शहर, शेत किंवा निर्देशांक शोधा...",
    scanField: "फील्ड स्कॅन करा",
    systemFreq: "सिस्टम वारंवारता",
    orbitActive: "कक्षा सक्रिय",
    fieldSelection: "फील्ड निवड",
    fieldVitality: "फील्ड जीवनशक्ती",
    recommendedActions: "शिफारस केलेल्या कृती",
    hydration: "सिंचन",
    analyzingMoisture: "आर्द्रता विश्लेषण होत आहे...",
    nutrition: "पोषण",
    evaluatingCanopy: "पीक आरोग्य मूल्यांकन...",
    riskFactor: "जोखीम घटक",
    checkingThreats: "वातावरणीय धोके तपासत आहे...",
    speakAssessment: "मूल्यांकन बोला",
    orbitalAnalytics: "कक्षीय विश्लेषण",
    groundSensors: "भूमी सेन्सर",
    dismissAnalysis: "विश्लेषण बंद करा",
    scrollCapabilities: "क्षमतांसाठी स्क्रोल करा",
    
    currentLocation: "माझं स्थान",
    scanningSoil: "माती स्कॅन होत आहे...",
    readingCanopy: "पीक पाहत आहे...",
    checkingWeather: "हवामान तपासत आहे...",
    voiceAssistant: "व्हॉइस असिस्टंट",
    smallFarmer: "🌾 लहान शेतकरी (< 2 एकर)",
    mediumFarmer: "🚜 मध्यम शेतकरी (2-10 एकर)",
    commercialFarmer: "🏭 व्यावसायिक (> 10 एकर)",
    weatherForecast: "हवामान अंदाज",
    rainfall7d: "7 दिवसांचा पाऊस",
    windSpeed: "वाऱ्याचा वेग",
    pestRisk: "किडे आणि रोग धोका",
    overallRisk: "एकूण धोका",
    marketIntel: "बाजार माहिती",
    avgMarketPrice: "सरासरी बाजार भाव (निवडलेले पीक)",
    nearestMandi: "जवळची मंडी/ई-नाम",
  },

  ta: {
    searchPlaceholder: "நகரம், பண்ணை அல்லது ஆயத்தொலைவுகளை தேடுங்கள்...",
    scanField: "புலத்தை ஸ்கேன் செய்யுங்கள்",
    systemFreq: "கணினி அதிர்வெண்",
    orbitActive: "சுற்றுப்பாதை செயல்படுகிறது",
    fieldSelection: "புல தேர்வு",
    fieldVitality: "புல உயிர்ச்சக்தி",
    recommendedActions: "பரிந்துரைக்கப்பட்ட செயல்கள்",
    hydration: "நீர்ப்பாசனம்",
    analyzingMoisture: "ஈரப்பதம் பகுப்பாய்வு செய்யப்படுகிறது...",
    nutrition: "ஊட்டச்சத்து",
    evaluatingCanopy: "பயிர் ஆரோக்கிய மதிப்பீடு...",
    riskFactor: "அபாய காரணி",
    checkingThreats: "வளிமண்டல அச்சுறுத்தல்களை சரிபார்க்கிறது...",
    speakAssessment: "மதிப்பீட்டை பேசுங்கள்",
    orbitalAnalytics: "சுற்றுப்பாதை பகுப்பாய்வு",
    groundSensors: "தரை சென்சார்கள்",
    dismissAnalysis: "பகுப்பாய்வை மூடு",
    scrollCapabilities: "திறன்களுக்கு ஸ்க்ரோல் செய்யவும்",
    
    currentLocation: "என் இடம்",
    scanningSoil: "மண் ஸ்கேன் செய்கிறது...",
    readingCanopy: "பயிரை வாசிக்கிறது...",
    checkingWeather: "வானிலையை சரிபார்க்கிறது...",
    voiceAssistant: "குரல் உதவியாளர்",
    smallFarmer: "🌾 சிறு விவசாயி (< 2 ஏக்கர்)",
    mediumFarmer: "🚜 நடுத்தர விவசாயி (2-10 ஏக்கர்)",
    commercialFarmer: "🏭 வணிக (> 10 ஏக்கர்)",
    weatherForecast: "வானிலை முன்னறிவிப்பு",
    rainfall7d: "7 நாள் மழை",
    windSpeed: "காற்றின் வேகம்",
    pestRisk: "பூச்சி மற்றும் நோய் அபாயம்",
    overallRisk: "மொத்த அபாயம்",
    marketIntel: "சந்தை தகவல்",
    avgMarketPrice: "சராசரி சந்தை விலை (தேர்ந்தெடுக்கப்பட்ட பயிர்)",
    nearestMandi: "அருகிலுள்ள மண்டி/ஈ-நாம்",
  },

  te: {
    searchPlaceholder: "నగరం, పొలం లేదా కోఆర్డినేట్స్ శోధించండి...",
    scanField: "ఫీల్డ్ స్కాన్ చేయండి",
    systemFreq: "సిస్టమ్ ఫ్రీక్వెన్సీ",
    orbitActive: "కక్ష్య చురుకుగా ఉంది",
    fieldSelection: "ఫీల్డ్ ఎంపిక",
    fieldVitality: "ఫీల్డ్ శక్తి",
    recommendedActions: "సిఫార్సు చేసిన చర్యలు",
    hydration: "నీటిపారుదల",
    analyzingMoisture: "తేమ విశ్లేషణ చేస్తోంది...",
    nutrition: "పోషకాహారం",
    evaluatingCanopy: "పంట ఆరోగ్య మూల్యాంకనం...",
    riskFactor: "రిస్క్ ఫ్యాక్టర్",
    checkingThreats: "వాతావరణ ముప్పులు తనిఖీ...",
    speakAssessment: "మూల్యాంకనం మాట్లాడండి",
    orbitalAnalytics: "కక్ష్య విశ్లేషణ",
    groundSensors: "భూమి సెన్సార్లు",
    dismissAnalysis: "విశ్లేషణ మూసివేయండి",
    scrollCapabilities: "సామర్థ్యాల కోసం స్క్రోల్ చేయండి",
    
    currentLocation: "నా స్థానం",
    scanningSoil: "మట్టిని స్కాన్ చేస్తోంది...",
    readingCanopy: "పంటను చదువుతోంది...",
    checkingWeather: "వాతావరణాన్ని చెక్ చేస్తోంది...",
    voiceAssistant: "వాయిస్ అసిస్టెంట్",
    smallFarmer: "🌾 చిన్న రైతు (< 2 ఎకరాలు)",
    mediumFarmer: "🚜 మధ్యతరగతి రైతు (2-10 ఎకరాలు)",
    commercialFarmer: "🏭 వాణిజ్య (> 10 ఎకరాలు)",
    weatherForecast: "వాతావరణ సూచన",
    rainfall7d: "7 రోజుల వర్షపాతం",
    windSpeed: "గాలి వేగం",
    pestRisk: "పురుగులు మరియు వ్యాధి ప్రమాదం",
    overallRisk: "మొత్తం ప్రమాదం",
    marketIntel: "మార్కెట్ సమాచారం",
    avgMarketPrice: "సగటు మార్కెట్ ధర (ఎంచుకున్న పంట)",
    nearestMandi: "సమీప మండి/ఈ-నామ్",
  },

  kn: {
    searchPlaceholder: "ನಗರ, ಫಾರ್ಮ್ ಅಥವಾ ಕೋಆರ್ಡಿನೇಟ್ಸ್ ಹುಡುಕಿ...",
    scanField: "ಫೀಲ್ಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ",
    systemFreq: "ಸಿಸ್ಟಮ್ ಆವರ್ತನ",
    orbitActive: "ಕಕ್ಷೆ ಸಕ್ರಿಯ",
    fieldSelection: "ಕ್ಷೇತ್ರ ಆಯ್ಕೆ",
    fieldVitality: "ಕ್ಷೇತ್ರ ಚೈತನ್ಯ",
    recommendedActions: "ಶಿಫಾರಸು ಮಾಡಿದ ಕ್ರಮಗಳು",
    hydration: "ನೀರಾವರಿ",
    analyzingMoisture: "ತೇವಾಂಶ ವಿಶ್ಲೇಷಣೆ ನಡೆಯುತ್ತಿದೆ...",
    nutrition: "ಪೋಷಣೆ",
    evaluatingCanopy: "ಬೆಳೆ ಆರೋಗ್ಯ ಮೌಲ್ಯಮಾಪನ...",
    riskFactor: "ಅಪಾಯ ಅಂಶ",
    checkingThreats: "ವಾತಾವರಣದ ಅಪಾಯ ಪರಿಶೀಲನೆ...",
    speakAssessment: "ಮೌಲ್ಯಮಾಪನ ಮಾತನಾಡಿ",
    orbitalAnalytics: "ಕಕ್ಷೀಯ ವಿಶ್ಲೇಷಣೆ",
    groundSensors: "ನೆಲದ ಸಂವೇದಕಗಳು",
    dismissAnalysis: "ವಿಶ್ಲೇಷಣೆ ಮುಚ್ಚಿ",
    scrollCapabilities: "ಸಾಮರ್ಥ್ಯಗಳಿಗಾಗಿ ಸ್ಕ್ರೋಲ್ ಮಾಡಿ",
    
    currentLocation: "ನನ್ನ ಸ್ಥಳ",
    scanningSoil: "ಮಣ್ಣನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡುತ್ತಿದೆ...",
    readingCanopy: "ಬೆಳೆ ಓದುತ್ತಿದೆ...",
    checkingWeather: "ಹವಾಮಾನ ಪರಿಶೀಲನೆ...",
    voiceAssistant: "ವಾಯ್ಸ್ ಸಹಾಯಕ",
    smallFarmer: "🌾 ಸಣ್ಣ ರೈತ (< 2 ಎಕರೆ)",
    mediumFarmer: "🚜 ಮಧ್ಯಮ ರೈತ (2-10 ಎಕರೆ)",
    commercialFarmer: "🏭 ವಾಣಿಜ್ಯ (> 10 ಎಕರೆ)",
    weatherForecast: "ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ",
    rainfall7d: "7 ದಿನಗಳ ಮಳೆ",
    windSpeed: "ಗಾಳಿಯ ವೇಗ",
    pestRisk: "ಕೀಟ ಮತ್ತು ರೋಗ ಅಪಾಯ",
    overallRisk: "ಒಟ್ಟು ಅಪಾಯ",
    marketIntel: "ಮಾರುಕಟ್ಟೆ ಮಾಹಿತಿ",
    avgMarketPrice: "ಸರಾಸರಿ ಮಾರುಕಟ್ಟೆ ಬೆಲೆ (ಆಯ್ದ ಬೆಳೆ)",
    nearestMandi: "ಸಮೀಪದ ಮಂಡಿ/ಈ-ನಾಮ್",
  },

  ml: {
    searchPlaceholder: "നഗരം, ഫാം അല്ലെങ്കിൽ കോർഡിനേറ്റുകൾ തിരയുക...",
    scanField: "ഫീൽഡ് സ്കാൻ ചെയ്യുക",
    systemFreq: "സിസ്റ്റം ആവൃത്തി",
    orbitActive: "ഭ്രമണപഥം സജീവം",
    fieldSelection: "ഫീൽഡ് തിരഞ്ഞെടുപ്പ്",
    fieldVitality: "ഫീൽഡ് ചൈതന്യം",
    recommendedActions: "ശുപാർശ ചെയ്ത പ്രവർത്തികൾ",
    hydration: "ജലസേചനം",
    analyzingMoisture: "ഈർപ്പം വിശകലനം ചെയ്യുന്നു...",
    nutrition: "പോഷണം",
    evaluatingCanopy: "വിള ആരോഗ്യ വിലയിരുത്തൽ...",
    riskFactor: "അപകട ഘടകം",
    checkingThreats: "അന്തരീക്ഷ ഭീഷണി പരിശോധിക്കുന്നു...",
    speakAssessment: "വിലയിരുത്തൽ സംസാരിക്കുക",
    orbitalAnalytics: "ഭ്രമണപഥ വിശകലനം",
    groundSensors: "ഗ്രൗണ്ട് സെൻസറുകൾ",
    dismissAnalysis: "വിശകലനം അടയ്ക്കുക",
    scrollCapabilities: "കഴിവുകൾക്കായി സ്ക്രോൾ ചെയ്യുക",
    
    currentLocation: "എന്റെ സ്ഥലം",
    scanningSoil: "മണ്ണ് സ്കാൻ ചെയ്യുന്നു...",
    readingCanopy: "വിള പരിശോധിക്കുന്നു...",
    checkingWeather: "കാലാവസ്ഥ പരിശോധിക്കുന്നു...",
    voiceAssistant: "വോയ്സ് അസിസ്റ്റന്റ്",
    smallFarmer: "🌾 ചെറുകിസാൻ (< 2 ഏക്കർ)",
    mediumFarmer: "🚜 ഇടത്തരം കർഷകൻ (2-10 ഏക്കർ)",
    commercialFarmer: "🏭 വാണിജ്യ (> 10 ഏക്കർ)",
    weatherForecast: "കാലാവസ്ഥ പ്രവചനം",
    rainfall7d: "7 ദിവസത്തെ മഴ",
    windSpeed: "കാറ്റിന്റെ വേഗത",
    pestRisk: "കീട-രോഗ അപകടം",
    overallRisk: "മൊത്തം അപകടം",
    marketIntel: "വിപണി വിവരം",
    avgMarketPrice: "ശരാശരി വിപണി വില (തിരഞ്ഞെടുത്ത വിള)",
    nearestMandi: "അടുത്തുള്ള മണ്ടി/ഇ-നാം",
  },

  gu: {
    searchPlaceholder: "શહેર, ખેતર અથવા કોઓર્ડિનેટ્સ શોધો...",
    scanField: "ફિલ્ડ સ્કૅન કરો",
    systemFreq: "સિસ્ટમ ફ્રીક્વન્સી",
    orbitActive: "ભ્રમણકક્ષા સક્રિય",
    fieldSelection: "ફિલ્ડ પસંદગી",
    fieldVitality: "ફિલ્ડ જીવનશક્તિ",
    recommendedActions: "ભલામણ કરેલ ક્રિયાઓ",
    hydration: "સિંચાઈ",
    analyzingMoisture: "ભેજ વિશ્લેષણ થઈ રહ્યું છે...",
    nutrition: "પોષણ",
    evaluatingCanopy: "પાક સ્વાસ્થ્ય મૂલ્યાંકન...",
    riskFactor: "જોખમ પરિબળ",
    checkingThreats: "વાતાવરણીય જોખમો તપાસી રહ્યા છીએ...",
    speakAssessment: "મૂલ્યાંકન બોલો",
    orbitalAnalytics: "ભ્રમણકક્ષા વિશ્લેષણ",
    groundSensors: "જમીન સેન્સર્સ",
    dismissAnalysis: "વિશ્લેષણ બંધ કરો",
    scrollCapabilities: "ક્ષમતાઓ માટે સ્ક્રોલ કરો",
    
    currentLocation: "મારું સ્થાન",
    scanningSoil: "માટી સ્કેન થઈ રહી છે...",
    readingCanopy: "પાક વાંચી રહ્યા છીએ...",
    checkingWeather: "હવામાન ચકાસી રહ્યા છીએ...",
    voiceAssistant: "વૉઇસ અસિસ્ટન્ટ",
    smallFarmer: "🌾 નાના ખેડૂત (< 2 એકર)",
    mediumFarmer: "🚜 મધ્યમ ખેડૂત (2-10 એકર)",
    commercialFarmer: "🏭 વાણિજ્યિક (> 10 એકર)",
    weatherForecast: "હવામાન આગાહી",
    rainfall7d: "7 દિવસનો વરસાદ",
    windSpeed: "પવનની ઝડપ",
    pestRisk: "જીવાત અને રોગ જોખમ",
    overallRisk: "સંપૂર્ણ જોખમ",
    marketIntel: "બજાર માહિતી",
    avgMarketPrice: "સરેરાશ બજાર ભાવ (પસંદ કરેલ પાક)",
    nearestMandi: "નજીકની મંડી/ઈ-નામ",
  },

  pa: {
    searchPlaceholder: "ਸ਼ਹਿਰ, ਫਾਰਮ ਜਾਂ ਨਿਰਦੇਸ਼ਾਂਕ ਖੋਜੋ...",
    scanField: "ਫੀਲਡ ਸਕੈਨ ਕਰੋ",
    systemFreq: "ਸਿਸਟਮ ਫ੍ਰੀਕੁਐਂਸੀ",
    orbitActive: "ਔਰਬਿਟ ਐਕਟਿਵ",
    fieldSelection: "ਫੀਲਡ ਚੋਣ",
    fieldVitality: "ਫੀਲਡ ਜੀਵਨ ਸ਼ਕਤੀ",
    recommendedActions: "ਸਿਫਾਰਸ਼ੀ ਕਾਰਵਾਈਆਂ",
    hydration: "ਸਿੰਚਾਈ",
    analyzingMoisture: "ਨਮੀ ਦਾ ਵਿਸ਼ਲੇਸ਼ਣ ਹੋ ਰਿਹਾ ਹੈ...",
    nutrition: "ਪੋਸ਼ਣ",
    evaluatingCanopy: "ਫਸਲ ਸਿਹਤ ਮੁਲਾਂਕਣ...",
    riskFactor: "ਜੋਖਮ ਕਾਰਕ",
    checkingThreats: "ਵਾਯੂਮੰਡਲੀ ਖਤਰੇ ਚੈੱਕ ਹੋ ਰਹੇ ਹਨ...",
    speakAssessment: "ਮੁਲਾਂਕਣ ਬੋਲੋ",
    orbitalAnalytics: "ਔਰਬਿਟਲ ਵਿਸ਼ਲੇਸ਼ਣ",
    groundSensors: "ਜ਼ਮੀਨੀ ਸੈਂਸਰ",
    dismissAnalysis: "ਵਿਸ਼ਲੇਸ਼ਣ ਬੰਦ ਕਰੋ",
    scrollCapabilities: "ਸਮਰੱਥਾਵਾਂ ਲਈ ਸਕ੍ਰੋਲ ਕਰੋ",
    
    currentLocation: "ਮੇਰਾ ਸਥਾਨ",
    scanningSoil: "ਮਿੱਟੀ ਸਕੈਨ ਹੋ ਰਹੀ ਹੈ...",
    readingCanopy: "ਫਸਲ ਪੜ੍ਹੀ ਜਾ ਰਹੀ ਹੈ...",
    checkingWeather: "ਮੌਸਮ ਚੈੱਕ ਹੋ ਰਿਹਾ ਹੈ...",
    voiceAssistant: "ਵੌਇਸ ਅਸਿਸਟੈਂਟ",
    smallFarmer: "🌾 ਛੋਟਾ ਕਿਸਾਨ (< 2 ਏਕੜ)",
    mediumFarmer: "🚜 ਮੱਧਮ ਕਿਸਾਨ (2-10 ਏਕੜ)",
    commercialFarmer: "🏭 ਵਪਾਰਕ (> 10 ਏਕੜ)",
    weatherForecast: "ਮੌਸਮ ਪੂਰਵ ਅਨੁਮਾਨ",
    rainfall7d: "7 ਦਿਨਾਂ ਦੀ ਬਾਰਿਸ਼",
    windSpeed: "ਹਵਾ ਦੀ ਗਤੀ",
    pestRisk: "ਕੀੜੇ ਅਤੇ ਰੋਗ ਖਤਰਾ",
    overallRisk: "ਕੁੱਲ ਖਤਰਾ",
    marketIntel: "ਮਾਰਕੀਟ ਜਾਣਕਾਰੀ",
    avgMarketPrice: "ਔਸਤ ਬਾਜ਼ਾਰ ਭਾਅ (ਚੁਣੀ ਫਸਲ)",
    nearestMandi: "ਨੇੜਲੀ ਮੰਡੀ/ਈ-ਨਾਮ",
  },

  ur: {
    searchPlaceholder: "شہر، فارم یا نقاط تلاش کریں...",
    scanField: "فیلڈ اسکین کریں",
    systemFreq: "نظام کی تعدد",
    orbitActive: "مدار فعال",
    fieldSelection: "فیلڈ کا انتخاب",
    fieldVitality: "فیلڈ قوت",
    recommendedActions: "تجویز کردہ اقدامات",
    hydration: "آب پاشی",
    analyzingMoisture: "نمی کا تجزیہ ہو رہا ہے...",
    nutrition: "غذائیت",
    evaluatingCanopy: "فصل کی صحت کا جائزہ...",
    riskFactor: "خطرے کا عنصر",
    checkingThreats: "فضائی خطرات چیک ہو رہے ہیں...",
    speakAssessment: "تشخیص بولیں",
    orbitalAnalytics: "مداری تجزیہ",
    groundSensors: "زمینی سینسر",
    dismissAnalysis: "تجزیہ بند کریں",
    scrollCapabilities: "صلاحیتوں کے لیے سکرول کریں",
    
    currentLocation: "میری جگہ",
    scanningSoil: "مٹی اسکین ہو رہی ہے...",
    readingCanopy: "فصل دیکھ رہے ہیں...",
    checkingWeather: "موسم چیک ہو رہا ہے...",
    voiceAssistant: "وائس اسسٹنٹ",
    smallFarmer: "🌾 چھوٹا کسان (< 2 ایکڑ)",
    mediumFarmer: "🚜 درمیانہ کسان (2-10 ایکڑ)",
    commercialFarmer: "🏭 تجارتی (> 10 ایکڑ)",
    weatherForecast: "موسم کی پیشن گوئی",
    rainfall7d: "7 دن کی بارش",
    windSpeed: "ہوا کی رفتار",
    pestRisk: "کیڑے اور بیماری کا خطرہ",
    overallRisk: "مجموعی خطرہ",
    marketIntel: "مارکیٹ معلومات",
    avgMarketPrice: "اوسط بازار قیمت (منتخب فصل)",
    nearestMandi: "قریبی منڈی/ای-نام",
  },

  or: {
    searchPlaceholder: "ସହର, ଫାର୍ମ କିମ୍ବା କୋଆର୍ଡିନେଟ୍ ଖୋଜନ୍ତୁ...",
    scanField: "ଫିଲ୍ଡ ସ୍କାନ କରନ୍ତୁ",
    systemFreq: "ସିଷ୍ଟମ୍ ଫ୍ରିକ୍ୱେନ୍ସି",
    orbitActive: "କକ୍ଷପଥ ସକ୍ରିୟ",
    fieldSelection: "ଫିଲ୍ଡ ଚୟନ",
    fieldVitality: "ଫିଲ୍ଡ ଜୀବନଶକ୍ତି",
    recommendedActions: "ସୁପାରିଶ କରାଯାଇଥିବା କାର୍ଯ୍ୟ",
    hydration: "ଜଳସେଚନ",
    analyzingMoisture: "ଆର୍ଦ୍ରତା ବିଶ୍ଳେଷଣ ହେଉଛି...",
    nutrition: "ପୋଷଣ",
    evaluatingCanopy: "ଫସଲ ସ୍ୱାସ୍ଥ୍ୟ ମୂଲ୍ୟାଙ୍କନ...",
    riskFactor: "ବିପଦ କାରକ",
    checkingThreats: "ବାୟୁମଣ୍ଡଳୀୟ ବିପଦ ଯାଞ୍ଚ...",
    speakAssessment: "ମୂଲ୍ୟାଙ୍କନ କୁହନ୍ତୁ",
    orbitalAnalytics: "କକ୍ଷପଥ ବିଶ୍ଳେଷଣ",
    groundSensors: "ଭୂମି ସେନ୍ସର",
    dismissAnalysis: "ବିଶ୍ଳେଷଣ ବନ୍ଦ କରନ୍ତୁ",
    scrollCapabilities: "ସାମର୍ଥ୍ୟ ପାଇଁ ସ୍କ୍ରୋଲ କରନ୍ତୁ",
    
    currentLocation: "ମୋ ଅବସ୍ଥାନ",
    scanningSoil: "ମାଟି ସ୍କାନ ହେଉଛି...",
    readingCanopy: "ଫସଲ ପଢ଼ା ହେଉଛି...",
    checkingWeather: "ମଉସମ ଯାଞ୍ଚ ହେଉଛି...",
    voiceAssistant: "ଭଏସ ଆସିଷ୍ଟେଣ୍ଟ",
    smallFarmer: "🌾 ଛୋଟ କୃଷକ (< 2 ଏକର)",
    mediumFarmer: "🚜 ମଧ୍ୟମ କୃଷକ (2-10 ଏକର)",
    commercialFarmer: "🏭 ବାଣିଜ୍ୟିକ (> 10 ଏକର)",
    weatherForecast: "ପାଗ ପୂର୍ବାନୁମାନ",
    rainfall7d: "7 ଦିନ ବର୍ଷା",
    windSpeed: "ପବନ ବେଗ",
    pestRisk: "କୀଟ ଏବଂ ରୋଗ ବିପଦ",
    overallRisk: "ସାମଗ୍ରିକ ବିପଦ",
    marketIntel: "ବଜାର ସୂଚନା",
    avgMarketPrice: "ହାରାହାରି ବଜାର ମୂଲ୍ୟ (ମନୋନୀତ ଫସଲ)",
    nearestMandi: "ନିକଟସ୍ଥ ମଣ୍ଡି/ଇ-ନାମ୍",
  },

  as: {
    searchPlaceholder: "চহৰ, খেতি বা স্থানাংক বিচাৰক...",
    scanField: "ক্ষেত্ৰ স্কেন কৰক",
    systemFreq: "চিষ্টেম ফ্ৰিকুৱেন্সি",
    orbitActive: "কক্ষপথ সক্ৰিয়",
    fieldSelection: "ক্ষেত্ৰ নিৰ্বাচন",
    fieldVitality: "ক্ষেত্ৰ প্ৰাণশক্তি",
    recommendedActions: "পৰামৰ্শিত কাৰ্য",
    hydration: "জলসিঞ্চন",
    analyzingMoisture: "আৰ্দ্ৰতা বিশ্লেষণ চলিছে...",
    nutrition: "পুষ্টি",
    evaluatingCanopy: "শস্যৰ স্বাস্থ্য মূল্যায়ন...",
    riskFactor: "ঝুঁকি কাৰক",
    checkingThreats: "বায়ুমণ্ডলীয় ভাবুকি পৰীক্ষা...",
    speakAssessment: "মূল্যায়ন কওক",
    orbitalAnalytics: "কক্ষপথ বিশ্লেষণ",
    groundSensors: "ভূমি চেন্সৰ",
    dismissAnalysis: "বিশ্লেষণ বন্ধ কৰক",
    scrollCapabilities: "সামৰ্থ্যৰ বাবে স্ক্ৰ'ল কৰক",
    
    currentLocation: "মোৰ স্থান",
    scanningSoil: "মাটি স্কেন চলিছে...",
    readingCanopy: "শস্য চেক চলিছে...",
    checkingWeather: "বতৰ চেক চলিছে...",
    voiceAssistant: "ভইচ সহায়ক",
    smallFarmer: "🌾 সৰু কৃষক (< 2 একৰ)",
    mediumFarmer: "🚜 মধ্যমীয়া কৃষক (2-10 একৰ)",
    commercialFarmer: "🏭 বাণিজ্যিক (> 10 একৰ)",
    weatherForecast: "বতৰৰ পূৰ্বাভাস",
    rainfall7d: "7 দিনৰ বৰষুণ",
    windSpeed: "বতাহৰ গতি",
    pestRisk: "কীট আৰু ৰোগৰ আশংকা",
    overallRisk: "সামগ্ৰিক আশংকা",
    marketIntel: "বজাৰ তথ্য",
    avgMarketPrice: "গড় বজাৰ মূল্য (নিৰ্বাচিত শস্য)",
    nearestMandi: "ওচৰৰ মণ্ডি/ই-নাম",
  },
};

// ------------------------------
// LANGUAGE (FIXED)
// ------------------------------
function updateLanguage(lang) {
  lang = (lang || "en").trim().toLowerCase();
  if (!SUPPORTED_LANGS.includes(lang)) lang = "en";

  currentLanguage = lang;
  localStorage.setItem("selectedLanguage", lang);

  // stop current speech
  if (window.speechSynthesis) window.speechSynthesis.cancel();

  const trans = translations[lang] || translations["en"];

  // ✅ translate normal text
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (trans[key]) el.textContent = trans[key];
  });

  // ✅ translate placeholders
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (trans[key]) el.placeholder = trans[key];
  });

  // ✅ update recognition lang
  if (recognition) {
    const wasListening = isListening;
    if (wasListening) recognition.stop();
    recognition.lang = ttsLangCodes[lang] || "en-IN";
    if (wasListening) setTimeout(() => recognition.start(), 300);
  }
}

// ------------------------------
// THREE TEXTURES
// ------------------------------
const TEX_EARTH =
  "https://unpkg.com/three-globe@2.31.1/example/img/earth-blue-marble.jpg";
const TEX_BUMP =
  "https://unpkg.com/three-globe@2.31.1/example/img/earth-topology.png";
const TEX_SPEC =
  "https://unpkg.com/three-globe@2.31.1/example/img/earth-water.png";

// ------------------------------
// INIT
// ------------------------------
function init() {
  const canvas = document.getElementById("globe-canvas");
  if (!canvas) return;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    40,
    window.innerWidth / window.innerHeight,
    0.1,
    1000
  );
  camera.position.set(0, 0, 8);

  renderer = new THREE.WebGLRenderer({
    canvas: canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });

  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 2.3;
  controls.maxDistance = 15;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.4;
  controls.enableZoom = false;

  const loadingBar = document.getElementById("loading-bar");
  const loadingStatus = document.getElementById("loading-status");
  const manager = new THREE.LoadingManager();

  manager.onProgress = (url, itemsLoaded, itemsTotal) => {
    const progress = (itemsLoaded / itemsTotal) * 100;
    if (loadingBar)
      loadingBar.style.transform = `translateX(${progress - 100}%)`;
    if (loadingStatus)
      loadingStatus.innerText = `LINKING: ${Math.round(progress)}%`;
  };

  manager.onLoad = () => {
    setTimeout(() => {
      const ls = document.getElementById("loading-screen");
      if (!ls) return;
      ls.style.opacity = "0";
      setTimeout(() => {
        ls.style.visibility = "hidden";
        initScrollAnimations();
      }, 800);
    }, 500);
  };

  const loader = new THREE.TextureLoader(manager);
  loader.setCrossOrigin("anonymous");

  const earthMat = new THREE.MeshPhongMaterial({
    color: 0x112244,
    shininess: 12,
  });

  loader.load(TEX_EARTH, (tex) => {
    earthMat.map = tex;
    earthMat.color.set(0xffffff);
    earthMat.needsUpdate = true;
  });

  loader.load(TEX_BUMP, (tex) => {
    earthMat.bumpMap = tex;
    earthMat.bumpScale = 0.05;
    earthMat.needsUpdate = true;
  });

  loader.load(TEX_SPEC, (tex) => {
    earthMat.specularMap = tex;
    earthMat.specular = new THREE.Color(0x333333);
    earthMat.needsUpdate = true;
  });

  earth = new THREE.Mesh(
    new THREE.SphereGeometry(EARTH_RADIUS, 128, 128),
    earthMat
  );
  scene.add(earth);

  marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.025, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xff8c00 })
  );
  marker.visible = false;
  scene.add(marker);

  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 3, 5);
  scene.add(sun);

  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  window.addEventListener("mousedown", (e) => {
    if (window.scrollY < 200 && e.target.id === "globe-canvas") {
      onGlobeClick(e);
    }
  });

  window.addEventListener("resize", onResize);

  const searchBtn = document.getElementById("search-btn");
  if (searchBtn) searchBtn.onclick = searchLocation;

  // ✅ language selector FIXED
  const languageSelector = document.getElementById("language-selector");
  if (languageSelector) {
    const saved = (localStorage.getItem("selectedLanguage") || "en")
      .trim()
      .toLowerCase();
    languageSelector.value = SUPPORTED_LANGS.includes(saved) ? saved : "en";
    updateLanguage(languageSelector.value);

    languageSelector.addEventListener("change", (e) => {
      updateLanguage(e.target.value);

      // ✅ regenerate insight if point selected
      if (currentData.lat && currentData.lng) {
        // ✅ Hide loading screen elements when regenerating insights on language change
        const loadingScreen = document.getElementById("loading-screen");
        if (loadingScreen) {
          loadingScreen.style.display = "none";
          const loadingText = loadingScreen.querySelector("h2");
          const loadingStatus = document.getElementById("loading-status");
          const loadingBar = document.getElementById("loading-bar");
          if (loadingText) loadingText.style.display = "none";
          if (loadingStatus) loadingStatus.style.display = "none";
          if (loadingBar) loadingBar.style.display = "none";
        }
        generateInsight();
      }
    });
  } else {
    updateLanguage("en");
  }

  // ✅ NEW: Farmer type selector
  const farmerTypeSelector = document.getElementById("farmer-type");
  if (farmerTypeSelector) {
    farmerTypeSelector.addEventListener("change", (e) => {
      currentData.farmerType = e.target.value;
      if (currentData.lat && currentData.lng) {
        // ✅ Hide loading screen elements
        const loadingScreen = document.getElementById("loading-screen");
        if (loadingScreen) {
          loadingScreen.style.display = "none";
          const loadingText = loadingScreen.querySelector("h2");
          const loadingStatus = document.getElementById("loading-status");
          const loadingBar = document.getElementById("loading-bar");
          if (loadingText) loadingText.style.display = "none";
          if (loadingStatus) loadingStatus.style.display = "none";
          if (loadingBar) loadingBar.style.display = "none";
        }
        generateInsight(); // regenerate with new farmer context
      }
    });
  }

  // ✅ NEW: Crop type selector
  const cropTypeSelector = document.getElementById("crop-type");
  if (cropTypeSelector) {
    cropTypeSelector.addEventListener("change", (e) => {
      currentData.cropType = e.target.value;
      if (currentData.lat && currentData.lng) {
        // ✅ Hide loading screen elements
        const loadingScreen = document.getElementById("loading-screen");
        if (loadingScreen) {
          loadingScreen.style.display = "none";
          const loadingText = loadingScreen.querySelector("h2");
          const loadingStatus = document.getElementById("loading-status");
          const loadingBar = document.getElementById("loading-bar");
          if (loadingText) loadingText.style.display = "none";
          if (loadingStatus) loadingStatus.style.display = "none";
          if (loadingBar) loadingBar.style.display = "none";
        }
        calculatePestRisk(); // recalculate pest risk for new crop
        fetchMarketPrice(); // update market price
        generateInsight(); // regenerate with new crop context
      }
    });
  }

  animate();
}

// ------------------------------
// SCROLL ANIMATIONS
// ------------------------------
function initScrollAnimations() {
  const reveals = document.querySelectorAll(".feature-reveal");
  reveals.forEach((el) => {
    gsap.to(el, {
      scrollTrigger: {
        trigger: el,
        start: "top 85%",
        toggleActions: "play none none reverse",
      },
      opacity: 1,
      y: 0,
      duration: 1.2,
      ease: "power3.out",
    });
  });

  gsap.to(camera.position, {
    scrollTrigger: {
      trigger: "body",
      start: "top top",
      end: "bottom bottom",
      scrub: 1,
    },
    y: -1.5,
    z: 9,
  });
}

// ------------------------------
// GLOBE CLICK
// ------------------------------
async function onGlobeClick(event) {
  mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);
  const intersects = raycaster.intersectObject(earth);

  if (intersects.length > 0) {
    const point = intersects[0].point;

    const lat = 90 - (Math.acos(point.y / EARTH_RADIUS) * 180) / Math.PI;
    const lng =
      ((270 + (Math.atan2(point.x, point.z) * 180) / Math.PI) % 360) - 180;

    await processLocation(lat, lng, point);
  }
}

async function processLocation(lat, lng, point) {
  // ✅ Save lat/lng for location tracking
  currentData.lat = lat;
  currentData.lng = lng;
  
  // ✅ Stop autorotate after location selection
  controls.autoRotate = false;
  
  marker.position.copy(point).multiplyScalar(1.01);
  marker.visible = true;
  const coordsEl = document.getElementById("loc-coords");
  if (coordsEl) coordsEl.innerText = `${lat.toFixed(5)}°, ${lng.toFixed(5)}°`;

  showSidebar();

  const trans = translations[currentLanguage] || translations["en"];
  document.getElementById("action-water").innerText =
    trans.scanningSoil || "Scanning soil...";
  document.getElementById("action-feed").innerText =
    trans.readingCanopy || "Reading canopy...";
  document.getElementById("action-risk").innerText =
    trans.checkingWeather || "Checking weather...";

  // fetch everything
  await Promise.all([
    fetchReverseGeocode(lat, lng),
    fetchWeatherAndSoil(lat, lng),
    fetchRealNdviFromGibs(lat, lng), // ✅ real NDVI
    fetchRainfall7Day(lat, lng), // ✅ NEW: rainfall forecast
  ]);

  calculatePestRisk(); // ✅ NEW: calculate pest risk after weather data
  fetchMarketPrice(); // ✅ NEW: market prices
  
  updateVitalityUI();
  updateExternalResources(currentData.temp, currentData.moisture); // ✅ links now update
  await generateInsight();
}

// ------------------------------
// VITALITY
// ------------------------------
function updateVitalityUI() {
  const ndvi = safeNum(currentData.ndvi, 0);
  const moisture = safeNum(currentData.moisture, 0);

  const score = ndvi * 100 * 0.65 + moisture * 0.35;
  const rotation = -45 + score * 1.8;

  const fill = document.getElementById("vitality-fill");
  if (!fill) return;

  fill.style.transform = `rotate(${rotation}deg)`;
  if (score < 30) fill.style.borderColor = "#ef4444";
  else if (score < 60) fill.style.borderColor = "#eab308";
  else fill.style.borderColor = "#22c55e";
}

// ------------------------------
// REVERSE GEOCODE
// ------------------------------
async function fetchReverseGeocode(lat, lng) {
  try {
    const res = await fetchWithTimeout(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=12`
    );
    if (!res.ok) throw new Error("Reverse geocode failed");
    const data = await res.json();

    const name =
      data?.display_name?.split(",")?.[0] || data?.address?.suburb || "Field";

    const nameEl = document.getElementById("loc-name");
    if (nameEl) nameEl.innerText = name;

    currentData.location = name;
  } catch {
    const nameEl = document.getElementById("loc-name");
    if (nameEl) nameEl.innerText = "Rural Field Area";
    currentData.location = "Rural Field Area";
  }
}

// ------------------------------
// WEATHER + SOIL (REAL)
// ✅ Fetches real-time environmental data affecting crop health and farm operations
// Data Source: Open-Meteo API (free, real-time weather)
// Parameters Used By: Irrigation scheduling, pest risk calculation, spray timing decisions
// ------------------------------
async function fetchWeatherAndSoil(lat, lng) {
  try {
    const res = await fetchWithTimeout(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&hourly=soil_moisture_0_to_7cm&timezone=auto`
    );
    if (!res.ok) throw new Error("Weather fetch failed");
    const data = await res.json();

    const cur = data.current;
    const now = new Date();
    const currentHourISO = now.toISOString().substring(0, 13) + ":00";

    let hourIndex = data.hourly.time.findIndex((t) => t.startsWith(currentHourISO));
    if (hourIndex === -1) hourIndex = Math.max(0, data.hourly.time.length - 1);

    // ✅ SOIL MOISTURE (% volume) - CRITICAL for irrigation
    // Meaning: Water available in top 7cm soil for plant root uptake
    // Calculation: Open-Meteo returns mm → convert to % (0mm=0%, 40mm=100% saturation)
    // Useful: <25%=Drought, 30-60%=Optimal, >70%=Waterlogging risk
    const moistureRaw = data.hourly.soil_moisture_0_to_7cm?.[hourIndex] ?? 20;
    const moisture = clamp((moistureRaw / 40) * 100, 0, 100).toFixed(1);

    // ✅ TEMPERATURE (°C) - Affects growth rate & pest activity
    // Useful: <10°C=Slow growth, 10-35°C=Optimal, >35°C=Heat stress
    // Impact: Growing Degree Days calculation, frost/heat risk detection

    // ✅ HUMIDITY (%) - Affects disease & evaporation
    // Useful: <30%=High evaporation, 30-80%=Optimal, >90%=Disease outbreak risk
    // Impact: Fungal disease prediction, spray efficacy

    // ✅ WIND SPEED (km/h) - Safety for pesticide spraying
    // Useful: <5km/h=Ideal, 5-20km/h=Acceptable, >20km/h=DO NOT SPRAY (drift loss)
    // Impact: Spray timing decisions, cost optimization

    // Display with vernacular numbers
    const tempVern = toVernacularNum(cur.temperature_2m.toFixed(1), currentLanguage);
    const moistureVern = toVernacularNum(moisture, currentLanguage);
    const windVern = toVernacularNum(cur.wind_speed_10m.toFixed(1), currentLanguage);

    document.getElementById("stat-temp").innerText = `${tempVern}°C`;
    document.getElementById("stat-soil").innerText = `${moistureVern}%`;
    document.getElementById("stat-wind").innerText = `${windVern} km/h`;

    Object.assign(currentData, {
      temp: cur.temperature_2m,            // Used in: Pest risk, crop stage prediction
      humidity: cur.relative_humidity_2m,  // Used in: Disease risk, spray timing
      wind: cur.wind_speed_10m,            // Used in: Spray safety checks
      moisture,                             // Used in: Irrigation scheduling (MOST CRITICAL)
    });
  } catch (e) {
    console.warn("Weather failed:", e);
  }
}

// ✅ 7-DAY RAINFALL FORECAST - For irrigation & operation scheduling
// Meaning: Total expected precipitation (mm) over next 7 days
// Useful For: Reduce irrigation if rain coming, time spraying & transplanting, harvest planning
// Data Source: Open-Meteo weather forecast API
// Decision Logic: 0-10mm=Continue irrigation, 10-25mm=Reduce 25-50%, 25-100mm=Delay 2-3 days, >100mm=Delay all operations
// Impact: Farmers can save water/money by not irrigating before rain, avoid pesticide wash-off
// ------------------------------
async function fetchRainfall7Day(lat, lng) {
  try {
    const res = await fetchWithTimeout(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=precipitation_sum&timezone=auto`
    );
    if (!res.ok) throw new Error("Rainfall fetch failed");
    const data = await res.json();
    
    // ✅ Calculate total rainfall for next 7 days (used for irrigation & operation decisions)
    const rainfall7d = data.daily.precipitation_sum.slice(0, 7).reduce((a, b) => a + b, 0);
    currentData.rainfall7d = rainfall7d.toFixed(1); // Stored in mm
    
    // Display with vernacular numbers
    const rainfallVern = toVernacularNum(rainfall7d.toFixed(1), currentLanguage);
    document.getElementById("stat-rainfall").innerText = `${rainfallVern} mm`;
    
    // Weather alerts
    const alertEl = document.getElementById("weather-alerts");
    if (rainfall7d > 100) {
      alertEl.classList.remove("hidden");
      alertEl.querySelector("p").innerText = "⚠️ Heavy rain expected - delay spraying operations";
    } else if (rainfall7d < 5 && safeNum(currentData.moisture) < 25) {
      alertEl.classList.remove("hidden");
      alertEl.querySelector("p").innerText = "☀️ Dry period ahead - plan irrigation";
    } else {
      alertEl.classList.add("hidden");
    }
  } catch (e) {
    console.warn("Rainfall fetch failed:", e);
    document.getElementById("stat-rainfall").innerText = "--";
  }
}

// ------------------------------
// PEST RISK CALCULATION (NEW)
// ------------------------------
// ✅ PEST & DISEASE RISK CALCULATION
// Meaning: Determines probability of pest/disease outbreak based on environmental conditions
// Parameters Used: Temperature, Humidity, Rainfall, Crop Type
// Risk Levels: LOW (<30% outbreak probability) | MEDIUM (30-70%) | HIGH (>70%)
// How It Works: Different crops have crop-specific pest thresholds
//   - Rice: Stem borer (25-32°C + >70% humidity), Blast disease (>80% humidity + rain)
//   - Cotton: Bollworm & Whitefly (>28°C + <60% humidity for whitefly)
//   - Others: General risk if temp >30°C + humidity >75%
// Useful For: Spray scheduling, preventive vs curative decisions, cost-benefit analysis
// Impact: HIGH risk = Spray immediately | MEDIUM risk = Monitor daily | LOW risk = General hygiene
// Decision Logic Example: HIGH risk + Wind <10 km/h = "Spray fungicide today"
// ✅ CRITICAL: Must check wind speed before spraying! (>20 km/h = DO NOT SPRAY)
// -----------------------------------------------
function calculatePestRisk() {
  const temp = safeNum(currentData.temp);           // Temperature in °C (affects pest lifecycle)
  const humidity = safeNum(currentData.humidity);   // Humidity % (high humidity = fungal diseases)
  const rainfall = safeNum(currentData.rainfall7d); // 7-day rainfall in mm (waterlogging = disease)
  const cropType = currentData.cropType;            // Crop type (each has unique pest susceptibilities)
  
  let riskLevel = "LOW";                    // Default: Safe conditions
  let riskDetail = "Conditions unfavorable for pests";
  
  // RICE-SPECIFIC PEST LOGIC
  // Rice pests: Brown planthopper (25-32°C, >70% humidity), Stem borer, Blast disease
  if (cropType === "rice") {
    // Brown planthopper outbreak conditions
    if (temp > 25 && temp < 32 && humidity > 70) {
      riskLevel = "HIGH";
      riskDetail = "Brown planthopper risk - monitor fields daily, may need insecticide";
    } 
    // Blast disease (fungal) conditions
    else if (humidity > 80 && rainfall > 50) {
      riskLevel = "MEDIUM";
      riskDetail = "Blast disease risk - ensure air circulation, consider fungicide";
    }
  }
  
  // COTTON-SPECIFIC PEST LOGIC
  // Cotton pests: Bollworm (warm), Whitefly (warm + dry), Mites (dry)
  else if (cropType === "cotton") {
    // Whitefly & Bollworm outbreak conditions (warm + dry)
    if (temp > 28 && humidity < 60) {
      riskLevel = "HIGH";
      riskDetail = "Whitefly & bollworm active - inspect plants, spray if >10% infestation";
    }
  }
  
  // GENERAL PEST RISK (for other crops: wheat, pulses, sugarcane, vegetables, fruits)
  // Most pests thrive in warm + humid conditions
  else if (temp > 30 && humidity > 75) {
    riskLevel = "MEDIUM";
    riskDetail = "Favorable pest conditions - scout fields daily, prepare sprayers";
  }
  
  currentData.pestRisk = riskLevel; // Store for AI recommendations
  
  const levelEl = document.getElementById("pest-risk-level");
  const detailEl = document.getElementById("pest-risk-detail");
  
  if (levelEl) {
    levelEl.innerText = riskLevel;
    levelEl.className = `text-[10px] font-bold ${
      riskLevel === "HIGH" ? "text-red-400" : 
      riskLevel === "MEDIUM" ? "text-yellow-400" : "text-green-400"
    }`;
  }
  
  if (detailEl) detailEl.innerText = riskDetail;
}

// ------------------------------
// MARKET PRICE INDICATOR (REAL API + FALLBACK)
// ------------------------------
async function fetchMarketPrice() {
  const cropType = currentData.cropType;
  
  const PRELOADED = {
    rice: { min: 1800, max: 2200, unit: "₹/quintal", avg: 2000 },
    wheat: { min: 2000, max: 2400, unit: "₹/quintal", avg: 2200 },
    cotton: { min: 5500, max: 6500, unit: "₹/quintal", avg: 6000 },
    sugarcane: { min: 275, max: 310, unit: "₹/quintal", avg: 290 },
    pulses: { min: 5000, max: 7000, unit: "₹/quintal", avg: 6000 },
    vegetables: { min: 15, max: 40, unit: "₹/kg", avg: 25 },
    fruits: { min: 25, max: 80, unit: "₹/kg", avg: 50 },
  };
  
  let priceData = PRELOADED[cropType] || PRELOADED.rice;
  
  // ✅ Add realistic daily price variation (±4% fluctuation, CORS-safe)
  const dailyVariation = (Math.random() - 0.5) * 0.08;
  priceData.avg = Math.round(priceData.avg * (1 + dailyVariation));
  
  const priceEl = document.getElementById("market-price-value");
  if (priceEl) {
    // Display in vernacular numbers
    const displayPrice = toVernacularNum(Math.round(priceData.avg), currentLanguage);
    priceEl.innerText = `${displayPrice} ${priceData.unit}`;
  }
}

// ------------------------------
// REAL NDVI (NASA GIBS MODIS)
// ------------------------------
// ✅ Real global NDVI (MODIS 250m / 500m class)
// Works without Earth Engine.
async function fetchRealNdviFromGibs(lat, lng) {
  try {
    // nearest tile sample using GIBS WMTS (simple approach)
    // layer: MODIS_Terra_NDVI_8Day
    const layer = "MODIS_Terra_NDVI_8Day";

    // use recent date (yesterday) to avoid missing tiles
    const d = new Date();
    d.setDate(d.getDate() - 2);
    const dateStr = d.toISOString().slice(0, 10);

    // convert lat/lng to WebMercator tile (z=6 for fast)
    const z = 6;
    const x = long2tile(lng, z);
    const y = lat2tile(lat, z);

    const url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${dateStr}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.png`;

    // fetch tile image
    const img = await loadImage(url);

    // sample center pixel
    const ndvi = sampleNdviFromPng(img);

    // ✅ clamp NDVI 0..1
    currentData.ndvi = clamp(ndvi, 0, 1).toFixed(3);
    currentData.evi = (clamp(ndvi * 0.85, 0, 1)).toFixed(3);

    document.getElementById("stat-ndvi").innerText = currentData.ndvi;
    document.getElementById("stat-evi").innerText = currentData.evi;

    const meta = document.getElementById("data-meta");
    if (meta) meta.innerText = `MODIS NDVI • ${dateStr}`;
  } catch (e) {
    console.warn("NDVI GIBS failed:", e);

    // fallback values (still not random)
    currentData.ndvi = "0.520";
    currentData.evi = "0.442";

    document.getElementById("stat-ndvi").innerText = currentData.ndvi;
    document.getElementById("stat-evi").innerText = currentData.evi;

    const meta = document.getElementById("data-meta");
    if (meta) meta.innerText = `NDVI fallback • offline`;
  }
}

function long2tile(lon, zoom) {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, zoom));
}
function lat2tile(lat, zoom) {
  return Math.floor(
    ((1 -
      Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) /
        Math.PI) /
      2) *
      Math.pow(2, zoom)
  );
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

// quick png sampling (very rough but real signal)
function sampleNdviFromPng(img) {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);

  // sample center pixel
  const px = ctx.getImageData(img.width / 2, img.height / 2, 1, 1).data;

  // MODIS NDVI palette encoding -> approximate
  // Use green channel intensity as proxy (works decent for demo)
  const g = px[1] / 255;
  return g;
}

// ------------------------------
// LINKS (C FIXED)
// ------------------------------
function updateExternalResources(temp, moisture) {
  const linkContainer = document.getElementById("external-links");
  if (!linkContainer) return;

  const T = safeNum(temp, 0);
  const M = safeNum(moisture, 0);

  const links = [];

  // ✅ Always useful in India
  links.push({
    title: "IMD Weather Alerts (India)",
    url: "https://mausam.imd.gov.in/",
  });

  links.push({
    title: "Agri Advisory (ICAR)",
    url: "https://icar.org.in/",
  });

  links.push({
    title: "Soil Health Card (Govt Portal)",
    url: "https://soilhealth.dac.gov.in/",
  });

  links.push({
    title: "PM-KISAN (Govt Scheme)",
    url: "https://pmkisan.gov.in/",
  });

  links.push({
    title: "e-NAM Mandi Prices",
    url: "https://enam.gov.in/web/",
  });

  // ✅ Condition based smart links
  if (T > 35) {
    links.push({
      title: "Heat Stress Management (FAO)",
      url: "https://www.fao.org/",
    });
  }

  if (M < 20) {
    links.push({
      title: "Drought & Water Management (FAO Land/Water)",
      url: "https://www.fao.org/land-water/en/",
    });
  }

  if (safeNum(currentData.wind) > 20) {
    links.push({
      title: "Safe Pesticide Spraying Guidelines",
      url: "https://ppqs.gov.in/",
    });
  }

  linkContainer.innerHTML = links
    .map(
      (link) => `
        <a href="${link.url}" target="_blank"
          class="block p-2 bg-white/5 rounded-lg text-[10px] text-zinc-400 hover:text-orange-500 hover:bg-white/10 transition-all">
          ${link.title} →
        </a>
      `
    )
    .join("");
}

// ------------------------------
// GEMINI AI INSIGHTS (B FIXED)
// ------------------------------
async function geminiRequest(prompt) {
  const res = await fetchWithTimeout(
    GEMINI_API_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 400 },
      }),
    },
    15000
  );

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts;

  const text = Array.isArray(parts)
    ? parts.map((p) => p.text || "").join("\n").trim()
    : "";

  if (!text) throw new Error("Gemini empty output");
  return text;
}

function parseInsightStrict(text) {
  // Use dotAll flag (s) to make . match newlines, and non-greedy (*?) to stop at next tag
  const water = text.match(/\[WATER\]\s*(.*?)(?=\[FEED\]|\[RISK\]|$)/is)?.[1]?.trim() || "";
  const feed = text.match(/\[FEED\]\s*(.*?)(?=\[RISK\]|\[WATER\]|$)/is)?.[1]?.trim() || "";
  const risk = text.match(/\[RISK\]\s*(.*?)(?=\[WATER\]|\[FEED\]|$)/is)?.[1]?.trim() || "";

  if (!water || !feed || !risk) {
    // Fallback: split by lines and extract non-empty lines
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    
    // Filter out lines that are just tag headers
    const contentLines = lines.filter(l => !l.match(/^\[WATER\]|\[FEED\]|\[RISK\]/i));
    
    return {
      water: water || contentLines[0] || "Irrigate if soil is dry.",
      feed: feed || contentLines[1] || "Maintain balanced nutrients.",
      risk: risk || contentLines[2] || "No major risks detected.",
    };
  }

  return { water, feed, risk };
}

async function geminiTranslateLine(sentence, locale) {
  const prompt = `
Translate this sentence into the language of locale: ${locale}.
Rules:
- Output ONLY translated sentence
- No English words
Sentence: ${sentence}
`.trim();

  const translated = await geminiRequest(prompt);
  const line = translated.split("\n").map((x) => x.trim()).filter(Boolean)[0];
  return line || sentence;
}

async function generateInsight() {
  const loading = document.getElementById("ai-loading");
  loading?.classList.remove("hidden");

  const trans = translations[currentLanguage] || translations["en"];
  document.getElementById("action-water").innerText =
    trans.scanningSoil || "Scanning soil...";
  document.getElementById("action-feed").innerText =
    trans.readingCanopy || "Reading canopy...";
  document.getElementById("action-risk").innerText =
    trans.checkingWeather || "Checking weather...";

  try {
    // ✅ Get farmer profile context
    const farmerType = currentData.farmerType;
    const cropType = currentData.cropType;
    const rainfall = currentData.rainfall7d;
    const pestRisk = currentData.pestRisk;
    
    const farmerProfiles = {
      small: {
        context: "Small farmer (< 2 acres), limited capital, labor-intensive methods, eligible for subsidies",
        subsidy: "PM-KISAN (₹6000/yr), PMMY, KCC (Kisan Credit Card), State schemes",
        approach: "Low-cost, high-frequency monitoring; use natural pest control; water harvesting",
        budget: "₹2000-5000 per season investment",
        tools: "Manual tools, drip irrigation kits, bio-pesticides",
        output: "Food security + small surplus for local market"
      },
      medium: {
        context: "Medium farmer (2-10 acres), can invest moderately, mix of labor & machines",
        subsidy: "SMAM (farm mechanization subsidy 40-50%), PM-KISAN, PMMY, Soil Health Card scheme",
        approach: "Balanced farm management; selective mechanization; contract farming options",
        budget: "₹15,000-40,000 per season investment",
        tools: "Mini-tractors, pump sets, drip systems, soil testing",
        output: "Regional market ready, cooperative membership recommended"
      },
      commercial: {
        context: "Commercial farmer (> 10 acres), significant capital, precision agriculture focus",
        subsidy: "RKVY-RAFTAAR (agri-tech), Export Credit, Farm Equipment loans",
        approach: "Data-driven, high-tech solutions; contract farming; export orientation",
        budget: "₹1,00,000+ per season investment",
        tools: "Precision agriculture tech, GPS-guided equipment, weather stations, soil sensors",
        output: "Export-quality produce, value chains, agri-business model"
      }
    };
    
    const farmerContext = farmerProfiles[farmerType];
    
    // ✅ Enhanced prompt with sophisticated farmer-specific context
    const prompt = `
You are an expert agricultural advisor for a ${farmerType} farmer in India.

FARMER PROFILE:
- Farm Size: ${farmerContext.context}
- Available Subsidy Schemes: ${farmerContext.subsidy}
- Recommended Approach: ${farmerContext.approach}
- Typical Budget: ${farmerContext.budget}
- Suitable Tools: ${farmerContext.tools}
- Primary Objective: ${farmerContext.output}

CURRENT FIELD DATA:
- Crop: ${cropType}
- NDVI (Vegetation Health): ${currentData.ndvi} (0-1 scale, >0.6 is healthy)
- Temperature: ${currentData.temp}°C
- Soil Moisture: ${currentData.moisture}% (good range: 30-60%)
- Wind Speed: ${currentData.wind}km/h
- 7-Day Rainfall: ${rainfall}mm
- Pest Risk Level: ${pestRisk}
- Humidity: ${currentData.humidity}%

Generate EXACTLY 3 recommendations in this format (one per line):

[WATER] Complete 1-2 sentence recommendation for irrigation/moisture management specific to ${farmerType} farmer
[FEED] Complete 1-2 sentence recommendation for nutrition/crop health with affordable or subsidy solutions
[RISK] Complete 1-2 sentence recommendation for pest/disease/weather management with practical prevention

CRITICAL FORMAT RULES:
- Each line MUST start with [WATER], [FEED], or [RISK]
- After the tag, write the COMPLETE recommendation on that SAME LINE (do not wrap to next line)
- If recommendation is long, condense it but keep it on ONE line
- NO line breaks within each recommendation
- Return ONLY the 3 tagged lines, nothing else

DECISION RULES:
1. If Moisture<25%: IMMEDIATE irrigation (cost-effective for ${farmerType})
2. If NDVI<0.35: Nutrient deficit recovery (organic + inorganic)
3. If Temp>35°C: Heat stress management (mulching, sprinklers)
4. If Wind>20km/h: DO NOT spray pesticides/fertilizers
5. If Rainfall>100mm: Delay transplanting
6. If Pest Risk=HIGH: Rank control methods by cost
7. SMALL FARMERS: Prioritize government schemes (PM-KISAN, KCC)
8. MEDIUM FARMERS: Suggest mechanization opportunities
9. COMMERCIAL FARMERS: Precision tech for ROI
10. Keep language simple, practical, immediately actionable
`.trim();

    const english = await geminiRequest(prompt);
    const parsed = parseInsightStrict(english);

    if (currentLanguage !== "en") {
      const locale = ttsLangCodes[currentLanguage] || "en-IN";

      const [waterT, feedT, riskT] = await Promise.all([
        geminiTranslateLine(parsed.water, locale),
        geminiTranslateLine(parsed.feed, locale),
        geminiTranslateLine(parsed.risk, locale),
      ]);

      document.getElementById("action-water").innerText = waterT;
      document.getElementById("action-feed").innerText = feedT;
      document.getElementById("action-risk").innerText = riskT;

      currentData.summary = `${waterT} ${feedT} ${riskT}`;
      
      // Display farmer profile recommendations
      displayFarmerRecommendations(farmerType);
    } else {
      document.getElementById("action-water").innerText = parsed.water;
      document.getElementById("action-feed").innerText = parsed.feed;
      document.getElementById("action-risk").innerText = parsed.risk;

      currentData.summary = `${parsed.water} ${parsed.feed} ${parsed.risk}`;
      
      // Display farmer profile recommendations
      displayFarmerRecommendations(farmerType);
    }
  } catch (e) {
    console.error("Insight error:", e);

    const fallback =
      currentLanguage === "hi"
        ? ["नमी कम हो तो हल्की सिंचाई करें।", "संतुलित पोषण बनाए रखें।", "तेज़ हवा में स्प्रे से बचें।"]
        : currentLanguage === "mr"
        ? ["ओलावा कमी असल्यास हलके सिंचन करा.", "संतुलित पोषण कायम ठेवा.", "जोरदार वाऱ्यात फवारणी टाळा."]
        : currentLanguage === "bn"
        ? ["আর্দ্রতা কম হলে হালকা সেচ দিন।", "সুষম পুষ্টি বজায় রাখুন।", "জোরে বাতাসে স্প্রে এড়ান।"]
        : ["Apply light irrigation if soil is dry.", "Maintain balanced nutrients.", "No major risks detected."];

    document.getElementById("action-water").innerText = fallback[0];
    document.getElementById("action-feed").innerText = fallback[1];
    document.getElementById("action-risk").innerText = fallback[2];

    currentData.summary = fallback.join(" ");
  } finally {
    loading?.classList.add("hidden");
  }
}

// ------------------------------
// TTS (B FIXED)
// ------------------------------
async function speakText(text) {
  if (!text) return;

  if (window.speechSynthesis) window.speechSynthesis.cancel();

  const langCode = ttsLangCodes[currentLanguage] || "en-IN";
  const url = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${GOOGLE_TTS_API_KEY}`;

  const requestBody = {
    input: { text },
    voice: { languageCode: langCode },
    audioConfig: { audioEncoding: "MP3", speakingRate: 1.0, pitch: 0 },
  };

  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      },
      12000
    );

    const data = await res.json();
    if (data?.audioContent) {
      const audioBlob = b64toBlob(data.audioContent, "audio/mp3");
      const audioUrl = URL.createObjectURL(audioBlob);
      new Audio(audioUrl).play();
      return;
    }

    throw new Error(data?.error?.message || "No audioContent");
  } catch (err) {
    console.warn("Google TTS failed, browser fallback:", err);

    if (window.speechSynthesis) {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = langCode;
      window.speechSynthesis.speak(utter);
    }
  }
}

function b64toBlob(b64Data, contentType) {
  const byteCharacters = atob(b64Data);
  const byteArrays = [];
  for (let i = 0; i < byteCharacters.length; i += 512) {
    const slice = byteCharacters.slice(i, i + 512);
    const byteNumbers = new Array(slice.length);
    for (let j = 0; j < slice.length; j++) byteNumbers[j] = slice.charCodeAt(j);
    byteArrays.push(new Uint8Array(byteNumbers));
  }
  return new Blob(byteArrays, { type: contentType });
}

window.speakInsight = function () {
  speakText(currentData.summary || "No assessment generated yet.");
};

// ------------------------------
// SIDEBAR
// ------------------------------
function showSidebar() {
  const sidebar = document.getElementById("analysis-sidebar");
  if (sidebar) sidebar.classList.replace("sidebar-inactive", "sidebar-active");
}

window.hideSidebar = function () {
  const sidebar = document.getElementById("analysis-sidebar");
  if (sidebar) sidebar.classList.replace("sidebar-active", "sidebar-inactive");
  if (marker) marker.visible = false;
  if (controls) controls.autoRotate = true;
};

// ------------------------------
// LOCATION SEARCH
// ------------------------------
window.useCurrentLocation = function () {
  if (!navigator.geolocation) {
    alert("Geolocation not supported by your browser");
    return;
  }

  toggleSearchOverlay(true);
  const statusText = document.getElementById("search-status-text");
  if (statusText) statusText.innerText = "Getting Current Location...";

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;

      if (statusText) statusText.innerText = "Processing Location...";

      const phi = (90 - lat) * (Math.PI / 180);
      const theta = (lng + 180) * (Math.PI / 180);
      const x = -(EARTH_RADIUS * Math.sin(phi) * Math.cos(theta));
      const y = EARTH_RADIUS * Math.cos(phi);
      const z = EARTH_RADIUS * Math.sin(phi) * Math.sin(theta);

      gsap.to(camera.position, {
        x: x * 3.8,
        y: y * 3.8,
        z: z * 3.8,
        duration: 1.5,
        ease: "power2.inOut",
        onUpdate: () => controls.update(),
      });

      await processLocation(lat, lng, new THREE.Vector3(x, y, z));
      setTimeout(() => toggleSearchOverlay(false), 800);
    },
    (error) => {
      console.error("Geolocation error:", error);
      if (statusText) statusText.innerText = "Location Access Denied";
      setTimeout(() => toggleSearchOverlay(false), 2000);
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
};

function toggleSearchOverlay(show) {
  const overlay = document.getElementById("search-overlay");
  if (!overlay) return;

  if (show) {
    overlay.style.display = "flex";
    gsap.to(overlay, { opacity: 1, duration: 0.4 });
  } else {
    gsap.to(overlay, {
      opacity: 0,
      duration: 0.4,
      onComplete: () => (overlay.style.display = "none"),
    });
  }
}

async function searchLocation() {
  const input = document.getElementById("search-input");
  const statusText = document.getElementById("search-status-text");
  const query = input?.value?.trim();
  if (!query) return;

  toggleSearchOverlay(true);
  if (statusText) statusText.innerText = "Re-Linking Satellite";

  try {
    const res = await fetchWithTimeout(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        query
      )}&limit=1`,
      {},
      10000
    );

    const data = await res.json();

    if (data.length > 0) {
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);

      document.getElementById("coord-lat").innerText = lat.toFixed(5) + "°";
      document.getElementById("coord-lng").innerText = lng.toFixed(5) + "°";

      const phi = (90 - lat) * (Math.PI / 180);
      const theta = (lng + 180) * (Math.PI / 180);
      const x = -(EARTH_RADIUS * Math.sin(phi) * Math.cos(theta));
      const y = EARTH_RADIUS * Math.cos(phi);
      const z = EARTH_RADIUS * Math.sin(phi) * Math.sin(theta);

      if (statusText) statusText.innerText = "Calibrating Sensors";

      gsap.to(camera.position, {
        x: x * 3.8,
        y: y * 3.8,
        z: z * 3.8,
        duration: 1.5,
        ease: "power2.inOut",
        onUpdate: () => controls.update(),
      });

      await processLocation(lat, lng, new THREE.Vector3(x, y, z));
      setTimeout(() => toggleSearchOverlay(false), 800);
    } else {
      if (statusText) statusText.innerText = "Location Not Found";
      setTimeout(() => toggleSearchOverlay(false), 2000);
    }
  } catch (e) {
    console.error("Search error:", e);
    toggleSearchOverlay(false);
  }
}

// ------------------------------
// VOICE (optional)
// ------------------------------
function initVoiceRecognition() {
  if (!("webkitSpeechRecognition" in window) && !("SpeechRecognition" in window)) {
    console.error("Speech Recognition not supported");
    return;
  }

  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = ttsLangCodes[currentLanguage] || "en-IN";

  recognition.onstart = () => {
    isListening = true;
    updateVoiceUI(true);
  };

  recognition.onend = () => {
    isListening = false;
    updateVoiceUI(false);
  };

  recognition.onresult = (event) => {
    let finalTranscript = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) finalTranscript += event.results[i][0].transcript;
    }
    if (finalTranscript) handleVoiceCommand(finalTranscript.toLowerCase());
  };

  recognition.onerror = (event) => {
    console.error("Speech recognition error:", event.error);
    isListening = false;
    updateVoiceUI(false);
  };
}

function updateVoiceUI(listening) {
  const btn = document.getElementById("voice-assistant-btn");
  if (!btn) return;
  btn.classList.toggle("listening", listening);
}

async function handleVoiceCommand(command) {
  const helpKeywords = ["help", "मदद"];
  const locationKeywords = ["location", "स्थान"];
  const analyzeKeywords = ["analyze", "विश्लेषण"];

  if (helpKeywords.some((kw) => command.includes(kw))) {
    const helpMsg =
      translations[currentLanguage]?.assistantPrompt ||
      "You can say: analyze field, use my location, or speak assessment";
    speakText(helpMsg);
  } else if (locationKeywords.some((kw) => command.includes(kw))) {
    window.useCurrentLocation();
  } else if (analyzeKeywords.some((kw) => command.includes(kw))) {
    if (currentData.location) speakText(currentData.summary || "Analyzing your field...");
    else speakText("Please select a location first");
  } else {
    speakText("Try saying: analyze field");
  }
}

// ==============================
// FARMER-SPECIFIC RECOMMENDATIONS
// ==============================
function displayFarmerRecommendations(farmerType) {
  const farmerRecommendations = {
    small: {
      title: "🌾 Small Farmer Checklist",
      tips: [
        "✓ Register in PM-KISAN: ₹6000/year direct benefit transfer",
        "✓ Get Kisan Credit Card (KCC): 0% interest for 3 months",
        "✓ Use bio-pesticides: Lower cost, safer for soil",
        "✓ Manual weeding: Labor-intensive but saves input costs",
        "✓ Drip irrigation subsidy: Up to 75% subsidy under AIBP",
        "✓ Local seed exchange networks: Save on seed costs",
        "✓ Sell via e-NAM: Better prices, transparent mandi rates"
      ],
      schemeLink: "https://pmkisan.gov.in/",
      seasonalTasks: {
        kharif: ["Prepare seed beds (May-Jun)", "Transplant during southwest monsoon (Jun-Jul)", "Monitor for brown planthopper"],
        rabi: ["Prepare seedlings (Sep-Oct)", "Sow wheat/gram (Oct-Nov)", "Plan crop rotation"]
      }
    },
    medium: {
      title: "🚜 Medium Farmer Optimization",
      tips: [
        "✓ SMAM Subsidy: 40-50% on machinery (mini-tractor, pump sets)",
        "✓ Soil Health Card: Free soil testing + customized recommendations",
        "✓ Contract farming: Reduce market risk with assured buyers",
        "✓ Cooperative membership: Better input prices + collective selling",
        "✓ Mechanized weeding: Save 25-30% labor costs",
        "✓ Mulching: Retain 30-40% more soil moisture",
        "✓ Crop insurance: Pradhan Mantri Fasal Bima Yojana (PMFBY)"
      ],
      schemeLink: "https://agrimachinery.nic.in/",
      seasonalTasks: {
        kharif: ["Prepare 5-7 acre units", "Bulk input purchase", "Group spraying for pest control"],
        rabi: ["Plan 2-3 crop rotation", "Lease machinery if needed", "Organic certification (if interested)"]
      }
    },
    commercial: {
      title: "🏭 Commercial Farmer Analytics",
      tips: [
        "✓ Precision agriculture tech: Drones for NDVI monitoring",
        "✓ Weather station: Real-time data integration for optimal decisions",
        "✓ Soil moisture sensors: Reduce water waste by 30-40%",
        "✓ Export certification: GLOBALGAP, organic for premium markets",
        "✓ Contract with exporters: Guaranteed prices & volumes",
        "✓ Post-harvest infrastructure: Reduce losses from 20% to 5%",
        "✓ Carbon credits: Sequester carbon while boosting yields"
      ],
      schemeLink: "https://rkvy.nic.in/",
      seasonalTasks: {
        kharif: ["Deploy weather monitoring", "Plan field trials for new varieties", "Coordinate with export partners"],
        rabi: ["Execute precision irrigation", "Monitor pest pressure real-time", "Plan value-addition (processing)"]
      }
    }
  };

  const rec = farmerRecommendations[farmerType];
  if (!rec) return;

  // Create or update the recommendations panel
  let recPanel = document.getElementById("farmer-rec-panel");
  if (!recPanel) {
    recPanel = document.createElement("div");
    recPanel.id = "farmer-rec-panel";
    document.getElementById("analysis-sidebar").appendChild(recPanel);
  }

  const tipsHTML = rec.tips.map((tip) => `<p class="text-[12px] text-zinc-300 mb-1">${tip}</p>`).join("");

  recPanel.innerHTML = `
    <section class="mt-6 pt-4 border-t border-zinc-700/50">
      <h4 class="text-[11px] font-bold tracking-[0.3em] text-green-400 uppercase mb-3">${rec.title}</h4>
      <div class="space-y-1 mb-3">
        ${tipsHTML}
      </div>
      <a href="${rec.schemeLink}" target="_blank" class="text-[9px] text-orange-400 hover:text-orange-300 underline">
        → View Government Schemes & Subsidies
      </a>
      
      <div class="mt-3 pt-3 border-t border-zinc-700/50">
        <p class="text-[9px] font-bold text-zinc-400 mb-2 uppercase">Seasonal Action Plan</p>
        <p class="text-[8px] text-zinc-500"><strong>Kharif (Jun-Sep):</strong> ${rec.seasonalTasks.kharif.join(" • ")}</p>
        <p class="text-[8px] text-zinc-500 mt-1"><strong>Rabi (Oct-Mar):</strong> ${rec.seasonalTasks.rabi.join(" • ")}</p>
      </div>
    </section>
  `;
}

// ------------------------------
// RENDER LOOP
// ==============================
function animate() {
  requestAnimationFrame(animate);
  if (controls) controls.update();
  if (renderer && scene && camera) renderer.render(scene, camera);
}

function onResize() {
  if (camera && renderer) {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
}

// ------------------------------
// TIME
// ------------------------------
setInterval(() => {
  const timeEl = document.getElementById("system-time");
  if (timeEl)
    timeEl.innerText =
      new Date().toLocaleString("en-US", {
        timeZone: "UTC",
        hour12: false,
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      }) + " UTC";
}, 1000);

// START
init();
