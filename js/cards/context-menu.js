import { dom } from './dom.js';
import { state } from './state.js';
import { redraw } from './renderer.js';
import { getMousePos, findCardContaining, measureQuadMm, sizePxToMm } from './utils.js';
import { pointInRectCard } from './rect-mode.js';
import { updateButtonStates, updateSettingsSummary, saveSettingsToStorage } from './ui.js';
import { exportSingleCard, getCardFileName, getExportExt } from './export.js';
import { deleteSelectedCard, deleteSelectedRectCard } from './card-operations.js';
import { showToast } from '../dialogs.js';
import { closeOpenStep } from './history.js';

let menuEl = null;

export function closeCardContextMenu() {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
}

function findRectCardIndexAt(x, y) {
    for (let i = state.rectCards.length - 1; i >= 0; i--) {
        if (pointInRectCard(x, y, state.rectCards[i])) return i;
    }
    return -1;
}

/** Target size (mm) of the card, or null if it has no 4 corners / no size. */
function getCardTargetMm(index, isRect) {
    const dpi = parseFloat(dom.dpiInput.value) || 300;
    if (isRect) {
        if (!(state.rectWidth > 0) || !(state.rectHeight > 0)) return null;
        return sizePxToMm(state.rectWidth, state.rectHeight, dpi);
    }
    return measureQuadMm(state.detectedCards[index], dpi);
}

function setMainTargetSize({ mmW, mmH }) {
    const row = dom.sizeListContainer.querySelector('.ce-size-row');
    if (!row) return;
    row.querySelector('.ceWidthInput').value = mmW.toFixed(1);
    row.querySelector('.ceHeightInput').value = mmH.toFixed(1);
    saveSettingsToStorage();
    updateSettingsSummary();
    showToast(`Target size set: ${mmW.toFixed(1)} × ${mmH.toFixed(1)} mm`);
}

function addItem(menu, label, onClick, { danger = false, disabled = false } = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ce-context-item' + (danger ? ' danger' : '');
    btn.setAttribute('role', 'menuitem');
    btn.textContent = label;
    btn.disabled = disabled;
    btn.addEventListener('click', () => {
        closeCardContextMenu();
        onClick();
        dom.canvas.focus({ preventScroll: true });
    });
    menu.appendChild(btn);
}

function openMenu(clientX, clientY, index, isRect) {
    closeCardContextMenu();

    const num = index + 1;
    const menu = document.createElement('div');
    menu.className = 'ce-context-menu';
    menu.setAttribute('role', 'menu');

    addItem(menu, `Save card #${num} (${getExportExt().toUpperCase()})`, () => exportSingleCard(index));

    const size = getCardTargetMm(index, isRect);
    if (size) {
        addItem(menu, `Set as main target size (${size.mmW.toFixed(1)} × ${size.mmH.toFixed(1)} mm)`,
            () => setMainTargetSize(size));
    }

    const sep = document.createElement('div');
    sep.className = 'ce-context-sep';
    menu.appendChild(sep);

    addItem(menu, `Delete card #${num}`, () => (isRect ? deleteSelectedRectCard() : deleteSelectedCard()), { danger: true });

    menu.title = getCardFileName(index);
    document.body.appendChild(menu);

    // Clamp inside the viewport
    const rect = menu.getBoundingClientRect();
    const margin = 4;
    const left = Math.max(margin, Math.min(clientX, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(clientY, window.innerHeight - rect.height - margin));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    menuEl = menu;
    const first = menu.querySelector('button:not(:disabled)');
    if (first) first.focus({ preventScroll: true });
}

export function handleCanvasContextMenu(e) {
    e.preventDefault();
    closeCardContextMenu();
    if (!state.isImageLoaded) return;
    // While drawing a polygon the right-click is reserved (undo last point, backlog item 4)
    if (state.isDrawingPolygon) return;

    const pos = getMousePos(e);
    const isRect = state.editMode === 'rect';
    let index = -1;

    if (isRect) {
        index = findRectCardIndexAt(pos.x, pos.y);
        if (index === -1) return;
        state.selectedRectCardIndex = index;
    } else {
        const card = findCardContaining(pos.x, pos.y);
        if (!card) return;
        index = state.detectedCards.indexOf(card);
        if (index === -1) return;
        state.selectedPoint = card[0];
    }

    closeOpenStep();
    updateButtonStates();
    redraw();
    openMenu(e.clientX, e.clientY, index, isRect);
}

export function initCardContextMenu() {
    dom.canvas.addEventListener('contextmenu', handleCanvasContextMenu);

    window.addEventListener('mousedown', (e) => {
        if (menuEl && !menuEl.contains(e.target)) closeCardContextMenu();
    }, true);
    window.addEventListener('keydown', (e) => {
        if (menuEl && e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeCardContextMenu();
            dom.canvas.focus({ preventScroll: true });
        }
    }, true);
    window.addEventListener('resize', closeCardContextMenu);
    window.addEventListener('blur', closeCardContextMenu);
    window.addEventListener('wheel', closeCardContextMenu, { passive: true });
    window.addEventListener('scroll', closeCardContextMenu, true);
}
