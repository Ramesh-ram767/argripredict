/**
 * HarvestMind Global Initialization
 * Handles Theme & Language persistence on every page load.
 */
(function() {
    // 1. Immediate Theme Application (Prevents White Flash)
    const savedTheme = localStorage.getItem('agripredict_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    
    // 2. Global Translation Logic (Google Translate Bridge)
    const savedLang = localStorage.getItem('agripredict_lang') || 'en';
    
    // Forcefully hide translation banners via injected style & constant purging
    const style = document.createElement('style');
    style.innerHTML = `
        iframe.skiptranslate,
        .goog-te-banner-frame.skiptranslate,
        .goog-te-banner-frame {
            display: none !important;
            visibility: hidden !important;
        }
        body { top: 0px !important; position: static !important; }
        html { height: auto !important; top: 0px !important; position: static !important; }
    `;
    document.head.appendChild(style);

    // Mutation observer to destroy the banner if Google tries to inject it later
    const observer = new MutationObserver(() => {
        const banner = document.querySelector('.goog-te-banner-frame');
        if (banner) banner.remove();
        if (document.body.style.top === '40px') document.body.style.top = '0px';
        if (document.documentElement.style.top === '40px') document.documentElement.style.top = '0px';
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });

    // Listen for language changes from the Google Translate dropdown
    document.addEventListener('change', (e) => {
        if (e.target.tagName === 'SELECT' && e.target.closest('#google_translate_element')) {
            const selectedLang = e.target.value;
            if (selectedLang) {
                localStorage.setItem('agripredict_lang', selectedLang);
                // Force sync cookie for immediate translation on all other pages
                document.cookie = `googtrans=/en/${selectedLang}; path=/`;
                document.cookie = `googtrans=/en/${selectedLang}; path=/; domain=${window.location.hostname}`;
                document.cookie = `googtrans=/en/${selectedLang}; path=/; domain=.${window.location.hostname}`;
            }
        }
    });

    if (savedLang !== 'en') {

        const script = document.createElement('script');
        script.src = `https://translate.googleapis.com/translate_a/element.js?cb=googleTranslateElementInit`;
        document.head.appendChild(script);

        window.googleTranslateElementInit = function() {
            new window.google.translate.TranslateElement({
                pageLanguage: 'en',
                includedLanguages: 'en,hi,or,te',
                autoDisplay: false
            }, 'google_translate_element');
            
            // Auto switch language after translator loads
            setTimeout(() => {
                const iframe = document.querySelector('.goog-te-menu-frame');
                if (!iframe) return;
                const innerDoc = iframe.contentDocument || iframe.contentWindow.document;
                const links = innerDoc.getElementsByTagName('a');
                for (let i = 0; i < links.length; i++) {
                    if (links[i].href.indexOf(savedLang) !== -1 || links[i].innerHTML.toLowerCase().includes(savedLang)) {
                        links[i].click();
                        break;
                    }
                }
            }, 1000);
            
            // Alternative generic approach since iframe content might be restricted
            setTimeout(() => {
                const selectElement = document.querySelector('.goog-te-combo');
                if (selectElement) {
                    selectElement.value = savedLang;
                    selectElement.dispatchEvent(new Event('change'));
                }
            }, 500);
        };
        
        // Ensure DOM is ready to append translate element
        document.addEventListener('DOMContentLoaded', () => {
             const translateDiv = document.createElement('div');
             translateDiv.id = 'google_translate_element';
             translateDiv.style.display = 'none'; // Hide ugly widget
             document.body.appendChild(translateDiv);
             
             // Trigger local dictionary translation after DOM is ready
             if (window.triggerTranslation) window.triggerTranslation();
        });
    }
})();
