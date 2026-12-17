import { db } from './firebase-config.js?v=4';
import {
  collection, onSnapshot, doc, updateDoc, query
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

import { requireStaff, logout } from './staff-session.js?v=4';

if (await requireStaff('worker')) initializeDashboard();

function initializeDashboard() {
  document.querySelector('main').hidden = false;

  // ── Sync Site Branding ─────────────────────────────────────────
  onSnapshot(doc(db, 'settings', 'branding'), (snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.data();
      if (data.ownerLogo) {
        const allDynamicLogos = document.querySelectorAll('#dynamic-owner-logo');
        allDynamicLogos.forEach(img => img.src = data.ownerLogo);
      }
    }
  });

  // ── DOM refs ─────────────────────────────────────────────────
  const ordersContainer = document.getElementById('live-orders-container');
  const logoutBtn       = document.getElementById('logout-btn');
  const totalCountEl    = document.getElementById('total-count');
  const paidCountEl     = document.getElementById('paid-count');
  const pendingCountEl  = document.getElementById('pending-count');

  // ── Session-based auth guard ─────────────────────────────────
  // The role is set in sessionStorage by customer.js when worker logs in


  // Show the username in the header


  // ── Logout ───────────────────────────────────────────────────
  logoutBtn.addEventListener('click', logout);

  // ── Real-time order listener ─────────────────────────────────
  function startOrderListener() {
    ordersContainer.innerHTML = '<div class="loader"><span class="spinner"></span>Connecting to live feed…</div>';

    const q = query(collection(db, 'orders'));
    let isInitialLoad = true;

    onSnapshot(q, (snapshot) => {
      // Check for NEW orders specifically (not just updates or initial load)
      const hasNewOrders = snapshot.docChanges().some(change => change.type === 'added');
      if (!isInitialLoad && hasNewOrders) {
        playNotificationSound();
        showToast('🔔 New Order Arrived!', 'success');
      }
      isInitialLoad = false;
      // Sort client-side: newest first (no Firestore index required)
      const docs = [...snapshot.docs].sort((a, b) => {
        const ta = a.data().timestamp?.seconds || 0;
        const tb = b.data().timestamp?.seconds || 0;
        return tb - ta;
      });
      const paidDocs = docs.filter(d => d.data().paid_status === 'Paid');
      const pendDocs = docs.filter(d => d.data().paid_status === 'Pending');

      const completed = docs.filter(entry => entry.data().order_status === 'Prepared').length;
      document.getElementById('open-order-count').textContent = docs.length - completed;
      document.getElementById('completed-order-count').textContent = completed;
      if (totalCountEl)   totalCountEl.textContent   = docs.length;
      if (paidCountEl)    paidCountEl.textContent    = paidDocs.length;
      if (pendingCountEl) pendingCountEl.textContent = pendDocs.length;

      if (docs.length === 0) {
        filterMessage.hidden = true;
        ordersContainer.innerHTML = `
          <div class="empty-state">
            <span class="icon">📋</span>
            No orders yet. Waiting for customers…
          </div>`;
        return;
      }

      ordersContainer.innerHTML = '';
      docs.forEach(docSnap => {
        const order = { id: docSnap.id, ...docSnap.data() };
        ordersContainer.appendChild(buildOrderCard(order));
      });
      filterOrders();
    }, (err) => {
      console.error('onSnapshot error:', err);
      ordersContainer.innerHTML = `
        <div class="empty-state">
          <span class="icon">⚠️</span>
          Failed to load orders. Check Firestore rules.
        </div>`;
    });
  }

  startOrderListener();

  // ── Build a single order card ─────────────────────────────────
  function buildOrderCard(order) {
    const isPaid     = order.paid_status === 'Paid';
    const isPrepared = order.order_status === 'Prepared';

    const card = document.createElement('div');
    const isFiveStar = order.rating === 5;
    card.dataset.orderStatus = order.order_status || 'Pending';
    card.className = `order-card ${isPaid ? 'paid' : 'pending'} ${isFiveStar ? 'five-star' : ''}`;
    card.id        = `order-${order.id}`;

    const itemsHtml = Array.isArray(order.items)
      ? order.items.map(i => `<span>${escHtml(i.name)} — ₹${Number(i.price).toFixed(2)}</span>`).join('<br>')
      : '<span>No items info</span>';

    const timestamp = order.timestamp?.toDate
      ? order.timestamp.toDate().toLocaleString()
      : '—';

    card.innerHTML = `
      <div class="order-info">
        <p class="order-id" style="color: #60a5fa; font-family: monospace;">🆔 ${order.id}</p>
        <h3 style="color: #4ade80; font-size: 1.5rem; letter-spacing: -0.5px;">₹${Number(order.total_amount || 0).toFixed(2)}</h3>
        <div class="items-list" >${itemsHtml}</div>
        <p class="meta" style="font-size: 0.95rem; line-height: 1.6;">
          <strong >Customer:</strong> <span class="customer-name">${escHtml(order.customer_name || '—')}</span><br>
          <strong >Mobile:</strong> <span class="customer-phone">${escHtml(order.customer_mobile || '—')}</span><br>
          <strong >Address:</strong> <span class="customer-address">${escHtml(order.customer_address || '—')}</span><br>
          <strong >Placed:</strong> <span >${timestamp}</span>
        </p>
      </div>
      <div class="order-actions">
        <span class="total-label">₹${Number(order.total_amount || 0).toFixed(2)}</span>

        <!-- Payment status badge -->
        <span class="badge ${isPaid ? 'badge-paid' : 'badge-pending'}">
          ${isPaid ? '✔ Paid' : '⏳ Pending'}
        </span>

        <!-- Preparation status badge -->
        <span class="badge ${isPrepared ? 'badge-done' : 'badge-prep'}">
          ${isPrepared ? 'Delivered' : 'In Progress'}
        </span>

        <!-- Mark as Prepared / Delivered -->
        ${!isPrepared ? `
          <button class="btn-orange prepare-btn" data-id="${order.id}">
            <svg class="btn-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M0 3.5A1.5 1.5 0 0 1 1.5 2h9A1.5 1.5 0 0 1 12 3.5V5h1.02a1.5 1.5 0 0 1 1.17.563l1.481 1.85a1.5 1.5 0 0 1 .329.938V10.5a1.5 1.5 0 0 1-1.5 1.5H14a2 2 0 1 1-4 0H5a2 2 0 1 1-3.998-.085A1.5 1.5 0 0 1 0 10.5zm1.294 7.456A2 2 0 0 1 4.732 11h5.536a2 2 0 0 1 .732-.732V3.5a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5v7a.5.5 0 0 0 .294.456M12 10a2 2 0 0 1 1.732 1h.768a.5.5 0 0 0 .5-.5V8.35a.5.5 0 0 0-.11-.312l-1.48-1.85A.5.5 0 0 0 13.02 6H12zm-9 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2m9 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2"/></svg>
            <span>Mark as Delivered</span>
          </button>` : `
          <button class="btn-ghost" disabled><svg class="btn-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M10.97 4.97a.75.75 0 0 1 1.07 1.05l-3.99 4.99a.75.75 0 0 1-1.08.02L4.324 8.384a.75.75 0 1 1 1.06-1.06l2.094 2.093 3.473-4.425z"/></svg><span>Delivered</span></button>`
        }

        <!-- Payment toggle: one-time only -->
        ${isPaid
          ? `<button class="btn-pay pay-btn" disabled style="opacity:0.6;cursor:default;"><svg class="btn-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0m-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-.01-1.05z"/></svg><span>Paid</span></button>`
          : `<button class="btn-pay pay-btn" data-id="${order.id}"><svg class="btn-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16"/><path d="m10.97 4.97-.02.022-3.473 4.425-2.093-2.094a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-1.071-1.05"/></svg><span>Mark as Paid</span></button>`
        }

        <!-- Worker WhatsApp to Customer -->
        <button class="btn-green wa-btn" data-id="${order.id}" style="background-color:#16A34A;color:white;border:none;border-radius:9px;padding:10px 18px;font-weight:600;cursor:pointer;margin-top:8px;width:100%;"><svg class="btn-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.9 7.9 0 0 0 13.6 2.326zM7.994 14.521a6.6 6.6 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.56 6.56 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592"/></svg><span>WhatsApp Receipt</span></button>
      </div>`;

    const prepBtn = card.querySelector('.prepare-btn');
    if (prepBtn) prepBtn.addEventListener('click', () => markPrepared(order.id, prepBtn));

    const payBtn = card.querySelector('.pay-btn:not([disabled])');
    if (payBtn)  payBtn.addEventListener('click', () => markPayment(order.id, 'Paid', payBtn));

    const waBtn = card.querySelector('.wa-btn');
    if (waBtn) {
      waBtn.addEventListener('click', () => {
        if (!order.customer_mobile) {
          showToast('No mobile number available.', 'error');
          return;
        }
        const message = `Hello ${order.customer_name},\n\nWe have received your order for ₹${Number(order.total_amount).toFixed(2)}.\n\nItems:\n${order.items.map(i => '- ' + i.name).join('\n')}\n\nDelivering to: ${order.customer_address}\n\nWe will update you soon! After delivery, please rate us here:\n${window.location.origin}/customer.html\n\nThank you for ordering!`;
        let phone = order.customer_mobile.replace(/\D/g, '');
        if (phone.length === 10) phone = '91' + phone;

        // ==========================================
        // NATIVE APP TRIGGER: Opens the native WhatsApp app directly
        // ==========================================
        const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

        const newWin = window.open(waUrl, '_blank');
        if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
          window.location.assign(waUrl);
        }

        /*
        // ==========================================
        // META CLOUD API BACKGROUND AUTOMATION (FOR LATER)
        // 100% Silent Background Sending
        // Uncomment this once you have your Permanent or Temporary Access Token
        // ==========================================
        // const metaToken = "YOUR_META_ACCESS_TOKEN_HERE";
        // const phoneNumberId = "YOUR_PHONE_NUMBER_ID_HERE";
        //
        // fetch(`https://graph.facebook.com/v17.0/${phoneNumberId}/messages`, {
        //   method: 'POST',
        //   headers: {
        //     'Authorization': `Bearer ${metaToken}`,
        //     'Content-Type': 'application/json'
        //   },
        //   body: JSON.stringify({
        //     messaging_product: "whatsapp",
        //     to: phone,
        //     type: "text",
        //     text: { body: message }
        //   })
        // })
        // .then(res => res.json())
        // .then(data => console.log('Message sent silently!', data))
        // .catch(err => console.error('Error sending Meta API message', err));
        */
      });
    }

    return card;
  }

  // ── Mark order as Prepared/Delivered ─────────────────────────
  async function markPrepared(orderId, btn) {
    btn.disabled    = true;
    btn.textContent = 'Updating…';
    try {
      await updateDoc(doc(db, 'orders', orderId), { order_status: 'Prepared' });
      showToast('Order marked as Delivered!', 'success');
    } catch (err) {
      console.error('Error updating order:', err);
      showToast('Failed to update order.', 'error');
      btn.disabled    = false;
      btn.textContent = 'Mark as Delivered';
    }
  }

  // ── Mark payment as Paid or Unpaid ────────────────────────────
  async function markPayment(orderId, status, btn) {
    btn.disabled    = true;
    btn.textContent = 'Updating…';
    try {
      await updateDoc(doc(db, 'orders', orderId), { paid_status: status });
      showToast(status === 'Paid' ? '✔ Marked as Paid!' : 'Marked as Unpaid.', 'success');
    } catch (err) {
      console.error('Error updating payment:', err);
      showToast('Failed to update payment status.', 'error');
      btn.disabled    = false;
      btn.textContent = status === 'Paid' ? '✔ Mark as Paid' : 'Mark as Unpaid';
    }
  }

  // ── Utilities ─────────────────────────────────────────────────
  function escHtml(str) {
    return String(str)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function showToast(msg, type = 'success') {
    let toast = document.getElementById('toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toast';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.className   = `show ${type}`;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { toast.className = ''; }, 4000);
  }

  // Play a realistic bell sound
  function playNotificationSound() {
    try {
      const bellAudio = new Audio('https://actions.google.com/sounds/v1/doors/store_door_chime.ogg');
      bellAudio.play().catch(e => console.warn('Bell audio blocked:', e));
    } catch (err) {
      console.warn('Audio blocked by browser policy:', err);
    }
  }

  const orderSearch = document.getElementById('order-search');
  const orderStatus = document.getElementById('order-filter');
  const filterMessage = document.getElementById('order-filter-message');

  function filterOrders() {
    const search = orderSearch.value.trim().toLowerCase();
    const status = orderStatus.value;
    let visible = 0;
    const cards = ordersContainer.querySelectorAll('.order-card');
    cards.forEach(card => {
      const matches = card.textContent.toLowerCase().includes(search)
        && (!status || card.dataset.orderStatus === status);
      card.hidden = !matches;
      visible += Number(matches);
    });
    filterMessage.hidden = !cards.length || visible > 0;
  }

  orderSearch.addEventListener('input', filterOrders);
  orderStatus.addEventListener('change', filterOrders);
}
