// Dictionary mappings for global translation
const i18nDict = {
    "Dashboard Overview": { "hi": "डैशबोर्ड अवलोकन", "or": "ଡ୍ୟାସବୋର୍ଡ ସମୀକ୍ଷା", "te": "డాష్‌బోర్డ్ అవలోకనం" },
    "Dashboard": { "hi": "डैशबोर्ड", "or": "ଡ୍ୟାସବୋର୍ଡ", "te": "డాష్‌బోର୍డ్" },
    "AI Crop Prediction": { "hi": "AI फसल भविष्यवाणी", "or": "ଏଆଇ ଫସଲ ଭବିଷ୍ୟବାଣୀ", "te": "AI పంట అంచనా" },
    "Weather & Soil Map": { "hi": "मौसम और मिट्टी का नक्शा", "or": "ପାଣିପାଗ ଏବଂ ମୃତ୍ତିକା ମାନଚିତ୍ର", "te": "వాతଅవలోకనం" },
    "Profile Settings": { "hi": "प्रोफ़ाइल सेटिंग्स", "or": "ପ୍ରୋଫାଇଲ୍ ସେଟିଂସମୂହ", "te": "ప్రొఫైల్ సెట్టింగ్‌లు" },
    "Profile": { "hi": "प्रोफ़ाइल", "or": "ପ୍ରୋଫାଇଲ୍", "te": "ప్రొఫైల్" },
    "Analytics": { "hi": "एनालिटिक्स", "or": "ବିଶ୍ଳେଷଣ", "te": "విశ్లేషణలు" },
    "Logout": { "hi": "लॉग आउट", "or": "ଲଗଆଉଟ୍", "te": "లాగ్ అవుట్" },
    "Back to Home": { "hi": "होम पर वापस", "or": "ମୂଳପୃଷ୍ଠାକୁ ଫେରନ୍ତୁ", "te": "హోమ్‌కు తిరిగి వెళ్ళు" },
    "Home": { "hi": "होम", "or": "ମୂଳପୃଷ୍ଠା", "te": "హోమ్" },
    "Ask AI ↗": { "hi": "AI से पूछें ↗", "or": "AI ପଚାରନ୍ତୁ ↗", "te": "AI ని అడగండి ↗" },
    "Run AI Analysis": { "hi": "AI विश्लेषण चलाएं", "or": "ଏଆଇ ବିଶ୍ଳେଷଣ ଚଲାନ୍ତୁ", "te": "AI విశ్లేషణను అమలు చేయండి" },
    "Live Weather & Climate Overview": { "hi": "लाइव मौसम और जलवायु अवलोकन", "or": "ଲାଇଭ୍ ପାଣିପାଗ ଏବଂ ଜଳବାୟୁ ସମୀକ୍ଷା", "te": "ప్రత్యక్ష వాతావరణ అవలోకనం" },
    "Current Location": { "hi": "वर्तमान स्थान", "or": "ବର୍ତ୍ତମାନର ସ୍ଥାନ", "te": "ప్రస్తుత స్థానం" },
    "Upload Photo": { "hi": "फ़ोटो अपलोड करें", "or": "ଫଟୋ ଅପଲୋଡ୍ କରନ୍ତୁ", "te": "ఫోటో అప్‌లోడ్ చేయండి" },
    "Language Preference": { "hi": "भाषा", "or": "ଭାଷା", "te": "భాష" },
    "App Theme": { "hi": "ऐप थीम", "or": "ଆପ୍ ଥିମ୍", "te": "యాప్ థీమ్" },
    "Save Changes": { "hi": "परिवर्तन सहेजें", "or": "ପରିବର୍ତ୍ତନଗୁଡिको ସେଭ୍ କରନ୍ତୁ", "te": "మార్పులను సేవ్ చేయండి" },
    "Crop Type": { "hi": "फसल का प्रकार", "or": "ଫସଲର ପ୍ରକାର", "te": "పంట రకం" },
    "Nitrogen": { "hi": "नाइट्रोजन", "or": "ଯବକ୍ଷାରଜାନ", "te": "నత్రజని" },
    "Phosphorus": { "hi": "फास्फोरस", "or": "ଭାସ୍କର", "te": "భాస్వరం" },
    "Temperature": { "hi": "तापमान", "or": "ତାପମାତ୍ରା", "te": "ఉష్ణోగ్రత" },
    "Rainfall": { "hi": "वर्षा", "or": "ବୃଷ୍ଟିପାତ", "te": "వర్షపాతం" },
    "Ask a Guider": { "hi": "मार्गदर्शक से पूछें", "or": "ମାର୍ଗଦର୍ଶକଙ୍କୁ ପଚାରନ୍ତୁ", "te": "గైడర్‌ను అడగండి" },
    "Voice Description": { "hi": "ध्वनि विवरण", "or": "ଭଏସ୍ ବିବରଣୀ", "te": "వాయిస్ వివరణ" },
    "Start Recording": { "hi": "रिकॉर्डिंग शुरू करें", "or": "ରେକର୍ଡିଂ ଆରମ୍ଭ କରନ୍ତୁ", "te": "రికార్డింగ్ ప్రారంభించండి" },
    "Send to Guider": { "hi": "मार्गदर्शक को भेजें", "or": "ମାର୍ଗଦର୍ଶକଙ୍କୁ ପଠାନ୍ତୁ", "te": "గైడర్‌కు పంపండి" },
    "Sync ESP32 Data": { "hi": "डेटा सिंक करें", "or": "ଡାଟା ସମକାଳିତ କରନ୍ତୁ", "te": "డేటాను సమకాలీకరించండి" },
    "IoT Soil Tester": { "hi": "मिट्टी परीक्षक", "or": "ମୃତ୍ତିକା ପରୀକ୍ଷକ", "te": "నేల టెస్టర్" },
    "Crop Insurance": { "hi": "फसल बीमा", "or": "ଫସଲ ବୀମା", "te": "పంటల బీమా" },
    "Satellite Scan": { "hi": "सैटेलाइट स्कैन", "or": "ସାଟେଲାଇଟ୍ ସ୍କାନ୍", "te": "శాటిలైట్ స్కాన్" },
    "Live GPS Tracker": { "hi": "लाइव जीपीएस ट्रैकर", "or": "ଲାଇଭ୍ ଜିପିଏସ୍ ଟ୍ରାକର୍", "te": "లావ్ జిపిఎస్ ట్రాకర్" },
    "Soil Testing": { "hi": "मिट्टी परीक्षण", "or": "ମୃତ୍ତିକା ପରୀକ୍ଷା", "te": "నేల పరీక్ష" },
    "Marketplace": { "hi": "बाज़ार", "or": "ବଜାର", "te": "మార్కెట్ ప్లేస్" },
    "Flood Cause": { "hi": "बाढ़ के कारण", "or": "ବନ୍ୟା କାରଣ", "te": "వరద కారణాలు" },
    "Flood Risk & Causes": { "hi": "बाढ़ जोखिम और कारण", "or": "ବନ୍ୟା ବିପଦ ଏବଂ କାରଣଗୁଡିକ", "te": "వరద ప్రమాదం & కారణాలు" },
    "About": { "hi": "बारे में", "or": "ବିଷୟରେ", "te": "గురించి" },
    "How It Works": { "hi": "यह कैसे काम करता है", "or": "ଏହା କିପରି କାମ କରେ", "te": "ఇది ఎలా పనిచేస్తుంది" },
    "Outcomes": { "hi": "परिणाम", "or": "ଫଳାଫଳ", "te": "ఫలితాలు" },
    "FAQ": { "hi": "सामान्य प्रश्न", "or": "ପ୍ରଶ୍ନୋତ୍ତର", "te": "తరచుగా అడిగే ప్రశ్నలు" },
    "Get Started": { "hi": "शुरू करें", "or": "ଆରମ୍ଭ କରନ୍ତୁ", "te": "ప్రారంభించండి" },
    "Open Dashboard": { "hi": "डैशबोर्ड खोलें", "or": "ଡ୍ୟାସବୋର୍ଡ ଖୋଲନ୍ତୁ", "te": "డాష్‌బోర్డ్ తెరవండి" },
    "Grow Smarter": { "hi": "समझदारी से खेती करें", "or": "ବୁଦ୍ଧିମାନ ଭାବରେ ବଢ଼ନ୍ତୁ", "te": "తెలివిగా ఎదగండి" },
    "Prediction Accuracy": { "hi": "भविष्यवाणी सटीकता", "or": "ଭବିଷ୍ୟବାଣୀ ସଠିକତା", "te": "అంచనా ఖచ్చితత్వం" },
    "Personal Information": { "hi": "व्यक्तिगत जानकारी", "or": "ବ୍ୟକ୍ତିଗତ ସୂଚନା", "te": "వ్యక్తిగత సమాచారం" },
    "Farm Portfolio": { "hi": "फार्म पोर्टफोलियो", "or": "ଫାର୍ମ ପୋର୍ଟଫୋଲିଓ", "te": "ఫామ్ పోర్ట్‌ఫోలియో" },
    "Credentials & IDs": { "hi": "क्रेडेंशियल्स और आईडी", "or": "ପରିଚୟପତ୍ର ଏବଂ ଆଇଡିଗୁଡିକ", "te": "ఆధారాలు మరియు IDలు" },
    "Agricultural Background": { "hi": "कृषि पृष्ठभूमि", "or": "କୃଷି ପୃଷ୍ଠଭୂମି", "te": "వ్యవసాయ నేపథ్యం" },
    "This Season Statistics": { "hi": "इस सीज़न के आँकड़े", "or": "ଏହି ରୁତୁର ପରିସଂଖ୍ୟାନ", "te": "ఈ సీజన్ గణాంకాలు" },
    "Insurance Coverage": { "hi": "बीमा कवरेज", "or": "ବୀମା କଭରେଜ୍", "te": "భీమా కవరేజ్" },
    "Bank Details": { "hi": "बैंक विवरण", "or": "ବ୍ୟାଙ୍କ ବିବରଣୀ", "te": "బ్యాంక్ వివరాలు" },
    "Account Settings": { "hi": "खाता सेटिंग्स", "or": "ଆକାଉଣ୍ଟ ସେଟିଂସମୂହ", "te": "ఖాతా సెట్టింగ్‌లు" }
};

function performI18nTranslation() {
    const lang = localStorage.getItem('agripredict_lang');
    if (!lang || lang === 'en') return;

    function translateNode(node) {
        if (node.nodeType === Node.TEXT_NODE) {
            let originalText = node.nodeValue;
            let replacedText = originalText;
            
            Object.keys(i18nDict).forEach(engKey => {
                if (replacedText.includes(engKey) && i18nDict[engKey][lang]) {
                    replacedText = replacedText.replace(engKey, i18nDict[engKey][lang]);
                }
            });

            if (replacedText !== originalText) {
                node.nodeValue = replacedText;
            }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE') return;

            if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') {
                if (node.placeholder) {
                    let replacedPlaceholder = node.placeholder;
                    Object.keys(i18nDict).forEach(engKey => {
                        if (replacedPlaceholder.includes(engKey) && i18nDict[engKey][lang]) {
                            replacedPlaceholder = replacedPlaceholder.replace(engKey, i18nDict[engKey][lang]);
                        }
                    });
                    if (replacedPlaceholder !== node.placeholder) {
                        node.placeholder = replacedPlaceholder;
                    }
                }
            }

            for (let child of node.childNodes) {
                translateNode(child);
            }
        }
    }

    translateNode(document.body);
}

document.addEventListener('DOMContentLoaded', () => setTimeout(performI18nTranslation, 100));
window.triggerTranslation = performI18nTranslation;
