export function createDialogsContainer() {
    let container = document.getElementById('custom-dialogs-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'custom-dialogs-container';
        document.body.appendChild(container);
    }
    return container;
}

export function showAlert(message) {
    return new Promise((resolve) => {
        const container = createDialogsContainer();
        
        const modal = document.createElement('div');
        modal.className = 'ce-modal ce-dialog-modal';
        
        modal.innerHTML = `
            <div class="ce-modal-content ce-dialog-content--alert">
                <div class="ce-modal-header">
                    <h3>Alert</h3>
                    <span class="ce-modal-close">&times;</span>
                </div>
                <div class="ce-modal-body ce-dialog-body-text">
                    <p>${message.replace(/\n/g, '<br>')}</p>
                </div>
                <div class="ce-modal-footer">
                    <button class="btn-primary">OK</button>
                </div>
            </div>
        `;
        
        container.appendChild(modal);
        
        const closeBtn = modal.querySelector('.ce-modal-close');
        const okBtn = modal.querySelector('.btn-primary');
        
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' || e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                cleanup();
            }
        };
        document.addEventListener('keydown', handleKeyDown);

        const cleanup = () => {
            document.removeEventListener('keydown', handleKeyDown);
            modal.remove();
            resolve();
        };
        
        closeBtn.addEventListener('click', cleanup);
        okBtn.addEventListener('click', cleanup);
        
        // Focus OK button for accessibility
        setTimeout(() => okBtn.focus(), 10);
    });
}

export function showConfirm(message) {
    return new Promise((resolve) => {
        const container = createDialogsContainer();
        
        const modal = document.createElement('div');
        modal.className = 'ce-modal ce-dialog-modal';
        
        modal.innerHTML = `
            <div class="ce-modal-content ce-dialog-content--confirm">
                <div class="ce-modal-header">
                    <h3>Confirm</h3>
                    <span class="ce-modal-close">&times;</span>
                </div>
                <div class="ce-modal-body ce-dialog-body-text">
                    <p>${message.replace(/\n/g, '<br>')}</p>
                </div>
                <div class="ce-modal-footer">
                    <button class="btn-secondary">Cancel</button>
                    <button class="btn-primary">OK</button>
                </div>
            </div>
        `;
        
        container.appendChild(modal);
        
        const closeBtn = modal.querySelector('.ce-modal-close');
        const cancelBtn = modal.querySelector('.btn-secondary');
        const okBtn = modal.querySelector('.btn-primary');
        
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                handleCancel();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                handleOk();
            }
        };
        document.addEventListener('keydown', handleKeyDown);

        const handleCancel = () => {
            document.removeEventListener('keydown', handleKeyDown);
            modal.remove();
            resolve(false);
        };
        
        const handleOk = () => {
            document.removeEventListener('keydown', handleKeyDown);
            modal.remove();
            resolve(true);
        };
        
        closeBtn.addEventListener('click', handleCancel);
        cancelBtn.addEventListener('click', handleCancel);
        okBtn.addEventListener('click', handleOk);
        
        // Focus OK button for accessibility
        setTimeout(() => okBtn.focus(), 10);
    });
}

export function showToast(message) {
    const container = createDialogsContainer();
    let toast = document.getElementById('ce-toast-notification');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'ce-toast-notification';
        toast.className = 'ce-toast';
        container.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    
    const audio = new Audio('assets/notification.mp3');
    audio.play().catch(e => console.warn('Could not play notification sound:', e));
    
    // Clear existing timeout
    if (toast.hideTimeout) clearTimeout(toast.hideTimeout);
    
    toast.hideTimeout = setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

export function showCardCountDialog(sourceCanvas) {
    return new Promise((resolve) => {
        const container = createDialogsContainer();
        
        const modal = document.createElement('div');
        modal.className = 'ce-modal ce-dialog-modal';
        
        let gridHtml = '';
        for (let i = 1; i <= 16; i++) {
            const tooltip = i <= 9 ? ` title="Hotkey: ${i}"` : '';
            gridHtml += `<button class="btn-secondary count-btn" data-count="${i}"${tooltip}>${i}</button>`;
        }
        gridHtml += `<button class="btn-primary count-btn ce-count-auto-btn" data-count="null" title="Hotkey: 0">Auto</button>`;
        
        let thumbHtml = '';
        if (sourceCanvas) {
            thumbHtml = `<div class="ce-count-thumb-wrap"><canvas id="cc-thumb-canvas" class="ce-count-thumb-canvas"></canvas></div>`;
        }

        modal.innerHTML = `
            <div class="ce-modal-content ce-dialog-content--count">
                <div class="ce-modal-header">
                    <h3>Expected Cards</h3>
                    <span class="ce-modal-close">&times;</span>
                </div>
                <div class="ce-modal-body">
                    ${thumbHtml}
                    <p class="ce-count-hint">Select how many cards are on this scan:</p>
                    <div class="ce-count-grid">
                        ${gridHtml}
                    </div>
                </div>
            </div>
        `;
        
        container.appendChild(modal);

        if (sourceCanvas) {
            const thumbCanvas = modal.querySelector('#cc-thumb-canvas');
            if (thumbCanvas) {
                const scale = Math.min(300 / sourceCanvas.width, 150 / sourceCanvas.height);
                thumbCanvas.width = sourceCanvas.width * scale;
                thumbCanvas.height = sourceCanvas.height * scale;
                const ctx = thumbCanvas.getContext('2d');
                ctx.drawImage(sourceCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
            }
        }
        
        const closeBtn = modal.querySelector('.ce-modal-close');
        
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cleanup(undefined);
            }
        };
        document.addEventListener('keydown', handleKeyDown);

        const cleanup = (value) => {
            document.removeEventListener('keydown', handleKeyDown);
            modal.remove();
            resolve(value);
        };
        
        closeBtn.addEventListener('click', () => cleanup(undefined));
        
        modal.querySelectorAll('.count-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const val = e.target.getAttribute('data-count');
                cleanup(val === 'null' ? null : parseInt(val, 10));
            });
        });
    });
}
