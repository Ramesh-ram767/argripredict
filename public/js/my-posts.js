// Marketplace management logic for the Profile page

// Shared auth helper
async function fetchWithAuth(url, options = {}) {
    const userStr = localStorage.getItem('agri_current_user');
    
    // MVP Mock Auth check
    if (userStr) {
        const user = JSON.parse(userStr);
        const headers = {
            'Content-Type': 'application/json',
            'x-user-id': user.id
        };
        return fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
    }

    // Firebase check
    if (!window.currentUser && !userStr) {
        alert("Please login first.");
        return null;
    }

    const token = await window.currentUser.getIdToken();
    const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
    };
    return fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
}

let myPostsData = { crops: [], tools: [], animals: [] };
let currentMyPostsTab = 'crops';

async function openMyPosts() {
    const modal = document.getElementById('my-posts-modal');
    if (modal) {
        modal.style.display = 'block';
        await loadMyPosts();
    }
}

function closeMyPosts() {
    const modal = document.getElementById('my-posts-modal');
    if (modal) {
        modal.style.display = 'none';
    }
}

async function loadMyPosts() {
    const container = document.getElementById('my-posts-container');
    container.innerHTML = '<p>Loading your posts...</p>';
    
    try {
        const res = await fetchWithAuth('/api/marketplace/my-posts');
        if (!res || !res.ok) throw new Error("Failed to load");
        
        myPostsData = await res.json();
        renderMyPosts();
    } catch (e) {
        container.innerHTML = `<p style="color:red">Error: ${e.message}</p>`;
    }
}

function switchMyPostsTab(tabId) {
    currentMyPostsTab = tabId;
    document.querySelectorAll('#my-posts-modal .tab-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(`btn-my-${tabId}`).classList.add('active');
    renderMyPosts();
}

function renderMyPosts() {
    const container = document.getElementById('my-posts-container');
    const posts = myPostsData[currentMyPostsTab] || [];
    container.innerHTML = '';
    
    if (posts.length === 0) {
        container.innerHTML = `<p>You haven't posted any ${currentMyPostsTab} yet.</p>`;
        return;
    }
    
    posts.forEach(item => {
        const id = item.id;
        const name = item.cropName || item.toolName || `${item.breed} ${item.animalType}`;
        const price = item.pricePerUnit || item.rentPricePerDay || item.salePrice || item.price;
        const statusClass = item.status === 'active' ? 'status-active' : 'status-sold';
        
        container.innerHTML += `
            <div class="listing-card ${item.status === 'sold' ? 'sold-out' : ''}">
                <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
                    <span style="font-size:1.5rem;">${getEmoji(currentMyPostsTab, item)}</span>
                    <span class="price-badge ${statusClass}">${item.status.toUpperCase()}</span>
                </div>
                <h3 style="margin-bottom:0.5rem;">${name}</h3>
                <p style="color:var(--muted); font-size:0.8rem; margin-bottom:1rem;">Posted on: ${new Date(item.createdAt).toLocaleDateString()}</p>
                
                <div style="display:flex; flex-direction:column; gap:0.5rem; margin-top:auto;">
                    <button class="btn btn-primary btn-sm" onclick="editPost('${currentMyPostsTab}', '${id}')">✏️ Update Details</button>
                    ${item.status === 'active' ? 
                        `<button class="btn btn-outline btn-sm" onclick="markAsSold('${currentMyPostsTab}', '${id}')">✅ Mark as Sold</button>` :
                        `<button class="btn btn-outline btn-sm" onclick="repost('${currentMyPostsTab}', '${id}')">🔄 Repost Listing</button>`
                    }
                    <button class="btn btn-sm" style="color:red; background:rgba(255,0,0,0.05);" onclick="deletePost('${currentMyPostsTab}', '${id}')">🗑️ Delete</button>
                </div>
            </div>
        `;
    });
}

function getEmoji(type, item) {
    if (type === 'crops') return (window.MarketData?.CROP_EMOJIS[item.cropName] || '🌾');
    if (type === 'tools') return '🚜';
    return (item.animalType === 'Cow' ? '🐄' : (item.animalType === 'Sheep' ? '🐑' : '🐐'));
}

async function markAsSold(type, id) {
    if (!confirm("Is this item sold out?")) return;
    const res = await fetchWithAuth(`/api/marketplace/${type}/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'sold' })
    });
    if (res && res.ok) {
        alert("Status updated to SOLD!");
        loadMyPosts();
    }
}

async function repost(type, id) {
    const res = await fetchWithAuth(`/api/marketplace/${type}/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'active', createdAt: new Date() })
    });
    if (res && res.ok) {
        alert("Listing reposted successfully!");
        loadMyPosts();
    }
}

async function deletePost(type, id) {
    if (!confirm("Are you sure you want to delete this listing permanently?")) return;
    const res = await fetchWithAuth(`/api/marketplace/${type}/${id}`, {
        method: 'DELETE'
    });
    if (res && res.ok) {
        alert("Listing deleted.");
        loadMyPosts();
    }
}

function editPost(type, id) {
    const post = myPostsData[type].find(p => p.id === id);
    const modal = document.getElementById('update-post-modal');
    const fieldsContainer = document.getElementById('dynamic-update-fields');
    
    document.getElementById('upd-post-id').value = id;
    document.getElementById('upd-post-type').value = type;
    
    let html = '';
    if (type === 'crops') {
        html = `
            <div class="form-group">
                <label class="form-label">Crop Name</label>
                <input type="text" id="upd-cropName" class="form-control" value="${post.cropName}" required>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
                <div class="form-group">
                    <label class="form-label">Quantity</label>
                    <input type="number" id="upd-quantity" class="form-control" value="${post.quantity}" required>
                </div>
                <div class="form-group">
                    <label class="form-label">Price Per Unit (₹)</label>
                    <input type="number" id="upd-pricePerUnit" class="form-control" value="${post.pricePerUnit}" required>
                </div>
            </div>
            <div class="form-group">
                <label class="form-label">Category</label>
                <input type="text" id="upd-category" class="form-control" value="${post.category}" required>
            </div>
        `;
    } else if (type === 'tools') {
        html = `
            <div class="form-group">
                <label class="form-label">Tool Name</label>
                <input type="text" id="upd-toolName" class="form-control" value="${post.toolName}" required>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
                <div class="form-group">
                    <label class="form-label">Rent Price/Day (₹)</label>
                    <input type="number" id="upd-rentPricePerDay" class="form-control" value="${post.rentPricePerDay}" required>
                </div>
                <div class="form-group">
                    <label class="form-label">Sale Price (₹)</label>
                    <input type="number" id="upd-salePrice" class="form-control" value="${post.salePrice}" required>
                </div>
            </div>
        `;
    } else if (type === 'animals') {
        html = `
            <div class="form-group">
                <label class="form-label">Animal Type & Breed</label>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
                    <input type="text" id="upd-animalType" class="form-control" value="${post.animalType}" required>
                    <input type="text" id="upd-breed" class="form-control" value="${post.breed}" required>
                </div>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
                <div class="form-group">
                    <label class="form-label">Age</label>
                    <input type="text" id="upd-age" class="form-control" value="${post.age}" required>
                </div>
                <div class="form-group">
                    <label class="form-label">Price (₹)</label>
                    <input type="number" id="upd-price" class="form-control" value="${post.price}" required>
                </div>
            </div>
        `;
    }
    
    fieldsContainer.innerHTML = html;
    
    // Animate opening
    modal.style.display = 'block';
    setTimeout(() => {
        modal.style.opacity = '1';
        modal.querySelector('.modal-content').style.transform = 'translateY(0)';
    }, 10);
}

function closeUpdateModal() {
    const modal = document.getElementById('update-post-modal');
    modal.style.opacity = '0';
    modal.querySelector('.modal-content').style.transform = 'translateY(-50px)';
    setTimeout(() => {
        modal.style.display = 'none';
    }, 300);
}

// Handle Form Submit
document.addEventListener('DOMContentLoaded', () => {
    const updateForm = document.getElementById('update-post-form');
    if(updateForm) {
        updateForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = document.getElementById('upd-post-id').value;
            const type = document.getElementById('upd-post-type').value;
            
            let updateData = {};
            if (type === 'crops') {
                updateData.cropName = document.getElementById('upd-cropName').value;
                updateData.quantity = parseFloat(document.getElementById('upd-quantity').value);
                updateData.pricePerUnit = parseFloat(document.getElementById('upd-pricePerUnit').value);
                updateData.category = document.getElementById('upd-category').value;
            } else if (type === 'tools') {
                updateData.toolName = document.getElementById('upd-toolName').value;
                updateData.rentPricePerDay = parseFloat(document.getElementById('upd-rentPricePerDay').value);
                updateData.salePrice = parseFloat(document.getElementById('upd-salePrice').value);
            } else if (type === 'animals') {
                updateData.animalType = document.getElementById('upd-animalType').value;
                updateData.breed = document.getElementById('upd-breed').value;
                updateData.age = document.getElementById('upd-age').value;
                updateData.price = parseFloat(document.getElementById('upd-price').value);
            }
            
            const btn = updateForm.querySelector('button[type="submit"]');
            const ogText = btn.innerHTML;
            btn.innerHTML = 'Saving...';
            
            try {
                const res = await fetchWithAuth(`/api/marketplace/${type}/${id}`, {
                    method: 'PUT',
                    body: JSON.stringify(updateData)
                });
                
                if (res && res.ok) {
                    if(window.showToast) window.showToast("Listing updated successfully!", "success");
                    closeUpdateModal();
                    loadMyPosts();
                } else {
                    if(window.showToast) window.showToast("Failed to update listing", "error");
                }
            } catch(e) {
                if(window.showToast) window.showToast("Error connecting to server", "error");
            } finally {
                btn.innerHTML = ogText;
            }
        });
    }
});

// Ensure style for sold items
const style = document.createElement('style');
style.textContent = `
    .sold-out { opacity: 0.6; filter: grayscale(0.5); }
    .status-active { background: var(--green-mid); }
    .status-sold { background: var(--muted) !important; }
    .btn-sm { padding: 0.4rem 0.8rem; font-size: 0.85rem; }
`;
document.head.appendChild(style);
