document.addEventListener('DOMContentLoaded', async () => {
    let userStr = localStorage.getItem('agri_current_user');
    if (!userStr) return window.location.replace('/login.html');
    
    let user = JSON.parse(userStr);
    
    // Fetch latest user data from server
    try {
        const res = await window.apiFetch('/api/auth/user', {
            headers: {}
        });
        if (res.ok) {
            user = await res.json();
            localStorage.setItem('agri_current_user', JSON.stringify(user));
        }
    } catch(e) {
        console.error("Failed to fetch fresh user data", e);
    }

    // Populate Identity & Info
    const populateUI = () => {
        const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Farmer';
        if (document.getElementById('prof-header-name')) document.getElementById('prof-header-name').innerText = fullName;
        if (document.getElementById('prof-firstname')) document.getElementById('prof-firstname').innerText = user.firstName || '-';
        if (document.getElementById('prof-lastname')) document.getElementById('prof-lastname').innerText = user.lastName || '-';
        if (document.getElementById('prof-phone')) document.getElementById('prof-phone').innerText = user.phone || 'Not added';
        if (document.getElementById('prof-email-val')) document.getElementById('prof-email-val').innerText = user.email || '-';
        if (document.getElementById('prof-age')) document.getElementById('prof-age').innerText = user.age ? `${user.age} years` : '-';
        if (document.getElementById('prof-address')) document.getElementById('prof-address').innerText = user.address || 'Address not listed';
        
        // Modal inputs
        if (document.getElementById('edit-fname')) document.getElementById('edit-fname').value = user.firstName || '';
        if (document.getElementById('edit-lname')) document.getElementById('edit-lname').value = user.lastName || '';
        if (document.getElementById('edit-phone')) document.getElementById('edit-phone').value = user.phone || '';
        if (document.getElementById('edit-age')) document.getElementById('edit-age').value = user.age || '';
        if (document.getElementById('edit-address')) document.getElementById('edit-address').value = user.address || '';

        // Role-specific UI adjustments
        if (user.role === 'guider') {
            // Hide farmer specific tabs
            const hideTabs = ['nav-farm', 'nav-credentials', 'nav-background', 'nav-statistics', 'nav-insurance', 'nav-bank'];
            hideTabs.forEach(id => {
                const el = document.getElementById(id);
                if (el) el.style.display = 'none';
            });

            // Show guider specific tabs
            const guiderTab = document.getElementById('nav-guider');
            if (guiderTab) guiderTab.style.display = 'block';
            const certTab = document.getElementById('nav-certificate');
            if (certTab) certTab.style.display = 'block';

            // Update Certificate details
            const certName = document.getElementById('cert-name');
            const certDate = document.getElementById('cert-date');
            if (certName) certName.innerText = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Guider';
            if (certDate && user.lastTestDate) certDate.innerText = new Date(user.lastTestDate).toLocaleDateString();

            // Hide Manage My Posts
            const managePostsBtn = document.getElementById('manage-posts-btn');
            if (managePostsBtn) managePostsBtn.style.display = 'none';

            // Navigation adjustments for Guider
            const bottomNav = document.getElementById('mobile-bottom-nav');
            if (bottomNav) bottomNav.remove();
            
            const backBtn = document.getElementById('back-to-dashboard-btn');
            if (backBtn) {
                backBtn.href = '/guider.html';
                backBtn.innerHTML = '&larr; Back to Guider Dashboard';
            }

            // Fetch and render Guider Stats
            window.apiFetch('/api/guider/stats', { headers: {} })
                .then(r => r.json())
                .then(data => {
                    const solvedEl = document.getElementById('guider-solved');
                    const scoreEl = document.getElementById('guider-score');
                    if (solvedEl) solvedEl.innerText = data.problemsSolved || 0;
                    if (scoreEl) scoreEl.innerText = data.score || 0;
                }).catch(e => console.error("Failed to fetch guider stats", e));
        }
    };

    populateUI();

    // Export function for downloading the certificate
    window.downloadCertificate = function() {
        const element = document.getElementById('certificate-container');
        const opt = {
            margin:       1,
            filename:     'AgriPredict_Guider_Certificate.pdf',
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'in', format: 'letter', orientation: 'landscape' }
        };
        html2pdf().set(opt).from(element).save();
    };

    // Load Settings
    const langInput = document.getElementById('prof-lang');
    if (langInput) langInput.value = localStorage.getItem('agripredict_lang') || 'en';

    const themeInput = document.getElementById('prof-theme');
    if (themeInput) themeInput.value = localStorage.getItem('agripredict_theme') || 'light';

    // Save Display Settings
    const saveSettingsBtn = document.getElementById('save-prof-settings-btn');
    if (saveSettingsBtn) {
        saveSettingsBtn.addEventListener('click', () => {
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
                status.style.display = 'block';
                status.innerText = "Display settings saved successfully!";
            }
            
            if (oldLang !== newLang) {
                setTimeout(() => window.location.reload(), 800);
            } else {
                setTimeout(() => {
                    if (status) status.style.display = 'none';
                }, 2000);
            }
        });
    }

    // Edit Profile Logic
    const editProfileForm = document.getElementById('edit-profile-form');
    if (editProfileForm) {
        editProfileForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = editProfileForm.querySelector('button[type="submit"]');
            btn.innerText = "Saving...";
            
            const payload = {
                firstName: document.getElementById('edit-fname').value,
                lastName: document.getElementById('edit-lname').value,
                phone: document.getElementById('edit-phone').value,
                age: document.getElementById('edit-age').value,
                address: document.getElementById('edit-address').value
            };

            try {
                const res = await window.apiFetch('/api/auth/user', {
                    method: 'PUT',
                    headers: { 
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(payload)
                });
                
                if (res.ok) {
                    const updatedUser = await res.json();
                    user = updatedUser;
                    localStorage.setItem('agri_current_user', JSON.stringify(user));
                    populateUI();
                    document.getElementById('edit-profile-modal').style.display = 'none';
                }
            } catch (err) {
                console.error("Error updating profile", err);
            } finally {
                btn.innerText = "Save Profile Changes";
            }
        });
    }

    // Change Password Logic (uses dedicated POST /api/auth/change-password endpoint)
    const changePwdForm = document.getElementById('change-password-form');
    if (changePwdForm) {
        changePwdForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const currentPassword = document.getElementById('current-password').value;
            const pwd1 = document.getElementById('new-password').value;
            const pwd2 = document.getElementById('confirm-password').value;
            const errEl = document.getElementById('pwd-error');
            
            if (pwd1 !== pwd2) {
                errEl.textContent = "Passwords don't match!";
                errEl.style.display = 'block';
                return;
            }
            if (pwd1.length < 10) {
                errEl.textContent = "New password must be at least 10 characters long.";
                errEl.style.display = 'block';
                return;
            }
            errEl.style.display = 'none';
            
            const btn = changePwdForm.querySelector('button[type="submit"]');
            btn.innerText = "Updating...";

            try {
                const res = await window.apiFetch('/api/auth/change-password', {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ currentPassword, newPassword: pwd1 })
                });
                
                if (res.ok) {
                    const data = await res.json().catch(() => ({}));
                    if (data && data.csrfToken && window.setCsrfToken) {
                        window.setCsrfToken(data.csrfToken);
                    }
                    btn.innerText = "Success!";
                    setTimeout(() => {
                        document.getElementById('change-password-modal').style.display = 'none';
                        changePwdForm.reset();
                        btn.innerText = "Update Password";
                    }, 1000);
                } else {
                    const errData = await res.json().catch(() => ({}));
                    errEl.textContent = errData.message || "Failed to update password.";
                    errEl.style.display = 'block';
                    btn.innerText = "Update Password";
                }
            } catch (err) {
                console.error("Error updating password", err);
                errEl.textContent = "Network error while updating password.";
                errEl.style.display = 'block';
                btn.innerText = "Update Password";
            }
        });
    }

    // Ensure Modals auto close on outside click
    window.onclick = function(event) {
        if (event.target.classList.contains('modal')) {
            event.target.style.display = "none";
        }
    }
});

// Global tab switcher for Profile Settings inner sidebar
function switchProfileTab(tabId) {
    // 1. Hide all `.tab-content` divs
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
    });

    // 2. Remove `.active` class from all Sidebar Nav elements
    document.querySelectorAll('#profile-nav-tabs li').forEach(li => {
        li.classList.remove('active');
    });

    // 3. Show matching tab & set nav item active
    const activeContent = document.getElementById(`tab-${tabId}`);
    if (activeContent) activeContent.classList.add('active');

    // Find the Nav ListItem corresponding to this tabId
    const navItems = document.querySelectorAll('#profile-nav-tabs li');
    navItems.forEach(li => {
        if (li.getAttribute('onclick') && li.getAttribute('onclick').includes(`'${tabId}'`)) {
            li.classList.add('active');
        }
    });
}
