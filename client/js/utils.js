document.addEventListener('DOMContentLoaded', () => {
    // 1. Button Ripple Effect
    const buttons = document.querySelectorAll('.btn');
    buttons.forEach(btn => {
        // Only if it doesn't already have it
        if (!btn.classList.contains('ripple')) {
            btn.classList.add('ripple');
        }
        btn.addEventListener('click', function(e) {
            let x = e.clientX - e.target.getBoundingClientRect().left;
            let y = e.clientY - e.target.getBoundingClientRect().top;
            let ripples = document.createElement('span');
            ripples.style.left = x + 'px';
            ripples.style.top = y + 'px';
            ripples.classList.add('ripple-span');
            this.appendChild(ripples);
            setTimeout(() => {
                ripples.remove();
            }, 600);
        });
    });

    // 2. Class-based Hover
    document.querySelectorAll('.glass-card').forEach(card => {
        if(!card.classList.contains('card-hover')) card.classList.add('card-hover');
    });

    // 3. Automated Number Counting
    window.animateCountUp = (element, targetValue, duration = 1500, suffix = '') => {
        if (!element) return;
        const startValue = 0;
        let startTime = null;

        function animationFunc(currentTime) {
            if (startTime === null) startTime = currentTime;
            const timeElapsed = currentTime - startTime;
            const progress = Math.min(timeElapsed / duration, 1);
            
            // easeOutExpo curve
            const easeProgress = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
            const currentVal = Math.floor(easeProgress * (targetValue - startValue) + startValue);
            
            element.innerHTML = `${currentVal}${suffix}`;
            
            if (progress < 1) {
                requestAnimationFrame(animationFunc);
            } else {
                element.innerHTML = `${targetValue}${suffix}`;
            }
        }
        requestAnimationFrame(animationFunc);
    };

    // 4. Custom Toast Push Notifications
    window.showToast = function(message, type = 'info') {
        let toastContainer = document.getElementById('toast-container');
        if (!toastContainer) {
            toastContainer = document.createElement('div');
            toastContainer.id = 'toast-container';
            toastContainer.style.position = 'fixed';
            toastContainer.style.top = '20px';
            toastContainer.style.right = '20px';
            toastContainer.style.zIndex = '9999';
            toastContainer.style.display = 'flex';
            toastContainer.style.flexDirection = 'column';
            toastContainer.style.gap = '10px';
            document.body.appendChild(toastContainer);
            
            // Add Styles
            const style = document.createElement('style');
            style.textContent = `
                .toast {
                    min-width: 250px;
                    padding: 1rem 1.5rem;
                    border-radius: 8px;
                    background: rgba(255, 255, 255, 0.95);
                    backdrop-filter: blur(10px);
                    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
                    border-left: 5px solid var(--primary);
                    color: var(--text);
                    font-weight: 500;
                    transform: translateX(120%);
                    transition: all 0.4s cubic-bezier(0.68, -0.55, 0.265, 1.55);
                    display: flex;
                    align-items: center;
                    gap: 10px;
                }
                .toast.show { transform: translateX(0); }
                .toast-success { border-left-color: #10b981; }
                .toast-error { border-left-color: #ef4444; }
                .toast-info { border-left-color: #3b82f6; }
            `;
            document.head.appendChild(style);
        }

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        
        let icon = 'ℹ️';
        if(type === 'success') icon = '✅';
        if(type === 'error') icon = '❌';

        toast.innerHTML = `<span style="font-size:1.2rem;">${icon}</span> <span>${message}</span>`;
        toastContainer.appendChild(toast);

        // Trigger animation
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                toast.classList.add('show');
            });
        });

        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 400);
        }, 4000);
    };
});
