document.addEventListener('DOMContentLoaded', () => {
    const userStr = localStorage.getItem('agri_current_user');
    if (!userStr) return window.location.replace('/login.html');
    
    const user = JSON.parse(userStr);
    
    // Sidebar is handled via navigation.js and sync_sb.js
    // We remove the broken dynamic-sidebar injection that caused script crashes.

    // Populate Identity
    document.getElementById('prof-name').innerText = user.name;
    document.getElementById('prof-role').innerText = user.role;
    if (user.name) document.getElementById('prof-avatar').innerText = user.name.charAt(0).toUpperCase();
    document.getElementById('prof-email').value = user.email;

    // Load Settings
    const langInput = document.getElementById('prof-lang');
    langInput.value = localStorage.getItem('agripredict_lang') || 'en';

    const themeInput = document.getElementById('prof-theme');
    themeInput.value = localStorage.getItem('agripredict_theme') || 'light';

    // Save Settings
    const profileForm = document.getElementById('profile-form');
    if (profileForm) {
        profileForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const oldLang = localStorage.getItem('agripredict_lang');
            const newLang = langInput.value;
            const newTheme = themeInput.value;

            localStorage.setItem('agripredict_lang', newLang);
            localStorage.setItem('agripredict_theme', newTheme);
            
            // Apply instantly with smooth CSS transition
            document.documentElement.style.transition = 'all 0.5s ease-in-out';
            document.documentElement.setAttribute('data-theme', newTheme);
            
            const status = document.getElementById('prof-status');
            if (status) {
                status.style.display = 'inline';
                status.innerText = "Saving settings...";
            }
            
            if (oldLang !== newLang) {
                setTimeout(() => window.location.reload(), 800);
            } else {
                setTimeout(() => {
                    if (status) status.innerText = "Settings Saved! ✅";
                    setTimeout(() => { if (status) status.style.display = 'none'; }, 2000);
                }, 500);
            }
        });
    }


    // Fetch Profile Stats
    const fetchStats = async () => {
        try {
            const res = await fetch('/api/auth/profile-stats', {
                headers: { 'x-user-id': user.id }
            });
            if (res.ok) {
                const stats = await res.json();
                
                if (user.role === 'farmer') {
                    document.getElementById('stat-1-label').innerText = 'Problems Posted';
                    document.getElementById('stat-1-val').innerText = stats.problemsCount;
                    document.getElementById('stat-2-label').innerText = 'Predictions Mapped';
                    document.getElementById('stat-2-val').innerText = stats.predictionsCount;
                } else if (user.role === 'guider') {
                    document.getElementById('stat-1-label').innerText = 'Solutions Provided';
                    document.getElementById('stat-1-val').innerText = stats.solutionsCount;
                    document.getElementById('stat-2-label').innerText = 'Certification';
                    document.getElementById('stat-2-val').innerText = user.testPassed ? 'Passed' : 'Pending';
                } else {
                    document.getElementById('stat-1-label').innerText = 'Total Users Mngd';
                    document.getElementById('stat-1-val').innerText = '∞';
                    document.getElementById('stat-2-label').innerText = 'Platform Status';
                    document.getElementById('stat-2-val').innerText = 'Healthy';
                }
            }
        } catch(e) {
            console.error("Could not load stats.", e);
        }
    };
    
    fetchStats();
});
