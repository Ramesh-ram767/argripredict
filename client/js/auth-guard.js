// ===== AUTH GUARD LOGIC =====
// This script runs on protected pages (dashboard, prediction, map, settings)
// and redirects the user back to the login page if they are not authenticated.

document.addEventListener('DOMContentLoaded', () => {
    // Check if we are using the Mock Auth (LocalStorage) or waiting for Firebase
    const currentUser = localStorage.getItem('agri_current_user');
    
    // In a real app with Firebase, you'd use auth.onAuthStateChanged()
    // For this MVP, if the mock user isn't in local storage, we boot them.
    if (!currentUser) {
        // Not logged in -> Redirect
        window.location.replace('/login.html');
    } else {
        // Optional: You can parse the user to get their role and hide/show Admin elements
        try {
            const userObj = JSON.parse(currentUser);
            console.log(`Logged in as: ${userObj.name} (Role: ${userObj.role})`);
            
            // If they are not an admin, we can hide admin-only links
            if (userObj.role !== 'admin') {
                const adminLinks = document.querySelectorAll('.admin-only');
                adminLinks.forEach(link => link.style.display = 'none');
            }
        } catch(e) {
            console.error("Error parsing user data", e);
        }
    }
});
