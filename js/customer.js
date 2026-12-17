import { auth, db } from './firebase-config.js?v=3';
import {
  collection, getDocs, getDoc, addDoc, deleteDoc, serverTimestamp, doc, updateDoc, setDoc, onSnapshot, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import { getStaffRole } from './staff-session.js?v=3';

// ── Image map ─────────────────────────────────────────────────
const PRODUCT_PHOTOS = new Map([
  ['chicken curry cut', 'curry-cut'],
  ['original chicken curry cut', 'curry-cut'],
  ['natu kodi eggs', 'country-eggs'],
  ['farm fresh classic eggs', 'country-eggs'],
  ['sonali natu kodi chicken', 'sonali-chicken'],
  ['chicken pickle', 'chicken-pickle'],
  ['premium chicken breast', 'chicken-breast'],
  ['chicken breast', 'chicken-breast'],
  ['chicken breast boneless', 'chicken-breast'],
  ['chicken keema mince', 'chicken-keema'],
  ['chicken keema', 'chicken-keema']
]);

const LEGACY_PHOTOS = new Map([
  ['images/chicken_curry.png', 'curry-cut'],
  ['images/chicken_breast.png', 'chicken-breast'],
  ['images/eggs.png', 'country-eggs'],
  ['images/keema.png', 'chicken-keema']
]);

const DEFAULT_IMG = 'images/logo.jpg';

function isValidRemoteOrRelativeUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\b/i.test(trimmed)) return false;
  return true;
}

function matchProductPhotoKey(name) {
  const exact = PRODUCT_PHOTOS.get(name);
  if (exact) return exact;
  if (/\bpickle\b/i.test(name)) return 'chicken-pickle';
  if (/\begg\b/i.test(name)) return 'country-eggs';
  if (/\b(sonali|natu kodi|country|desi)\b/i.test(name)) return 'sonali-chicken';
  if (/\b(keema|mince)\b/i.test(name)) return 'chicken-keema';
  if (/\b(breast|boneless)\b/i.test(name)) return 'chicken-breast';
  if (/\b(curry|chicken)\b/i.test(name)) return 'curry-cut';
  return '';
}

function getProductImage(product) {
  const name = String(product.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const source = product.imageUrl || product.image;
  const localPhoto = matchProductPhotoKey(name) || LEGACY_PHOTOS.get(source);
  if (isValidRemoteOrRelativeUrl(source) && !LEGACY_PHOTOS.has(source) && !source.endsWith('logo.jpg')) {
    return source;
  }
  return localPhoto ? `images/${localPhoto}.webp` : DEFAULT_IMG;
}

let cart          = [];
let productsCache = [];
let isAdminMode   = false;

// ── DOM refs – Shop ───────────────────────────────────────────
const productContainer  = document.getElementById('productsGrid') || document.getElementById('product-container');
const cartItemsWrap     = document.getElementById('cart-items-wrap');
const cartEmptyMsg      = document.getElementById('cart-empty-msg');
const cartTotalEl       = document.getElementById('cart-total');
const cartCountBadge    = document.getElementById('cart-count-badge');
const placeOrderBtn     = document.getElementById('place-order-btn');
const cartSidebar       = document.getElementById('cart-sidebar');
const cartToggleBtn     = document.getElementById('cart-toggle-btn');
const cartCloseBtn      = document.getElementById('cart-close-btn');

const adminPanel = document.getElementById('admin-panel');
const addProductForm = document.getElementById('add-product-form');
const apfSubmitBtn = document.getElementById('apf-submit-btn');
const apfError = document.getElementById('apf-error');

let stopOwnerProfileListener;
onAuthStateChanged(auth, async user => {
  const role = await getStaffRole(user).catch(() => null);
  if (auth.currentUser !== user) return;
  isAdminMode = role === 'admin';
  adminPanel.style.display = isAdminMode ? 'block' : 'none';
  document.body.classList.toggle('admin-mode', isAdminMode);
  if (isAdminMode && ['#admin-panel', '#add-product-form'].includes(location.hash)) {
    document.querySelector(location.hash).scrollIntoView();
  }
  stopOwnerProfileListener?.();
  stopOwnerProfileListener = isAdminMode ? onSnapshot(doc(db, 'settings', 'branding'), snapshot => {
    document.getElementById('owner-profile-preview').src = snapshot.data()?.ownerLogo || 'images/logo.jpg';
  }, error => console.warn('Owner profile unavailable:', error.code)) : undefined;
  if (productsCache.length) renderCatalog();
});

// ── Image compression helper ──────────────────────────────────
function compressImage(file, targetWidth, targetHeight, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let sw = img.width;
        let sh = img.height;
        let sx = 0;
        let sy = 0;

        const targetAspect = targetWidth / targetHeight;
        const imgAspect = sw / sh;

        if (imgAspect > targetAspect) {
          const newSw = sh * targetAspect;
          sx = (sw - newSw) / 2;
          sw = newSw;
        } else {
          const newSh = sw / targetAspect;
          sy = (sh - newSh) / 2;
          sh = newSh;
        }

        const canvas = document.createElement('canvas');
        canvas.width  = targetWidth;
        canvas.height = targetHeight;
        canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Failed to load image for compression'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

// ── Image preview wiring ──────────────────────────────────────
const apfImageInput   = document.getElementById('apf-image');
const apfImagePreview = document.getElementById('apf-image-preview');
const apfImageLabel   = document.getElementById('apf-image-label');

let _addProductCompressedImage = null;

if (apfImageInput) {
  apfImageInput.addEventListener('change', async () => {
    const file = apfImageInput.files[0];
    if (!file) return;
    apfImageLabel.textContent = '⏳ Compressing…';
    try {
      _addProductCompressedImage = await compressImage(file, 600, 600, 0.8);
      apfImagePreview.src          = _addProductCompressedImage;
      apfImagePreview.style.display = 'block';
      apfImageLabel.textContent    = `✅ ${file.name}`;
      apfImageLabel.classList.add('has-image');
    } catch (e) {
      console.error('Compression error:', e);
      apfImageLabel.textContent    = `❌ Invalid image file`;
    }
  });
}

// ── Branding Upload wiring with Dimension Modal ───────────────
const brandingImageInput = document.getElementById('branding-owner-logo');
const brandingImageLabel = document.getElementById('branding-owner-logo-label');
const brandingModalOverlay = document.getElementById('branding-modal-overlay');
const brandingModal        = document.getElementById('branding-modal');
const brandingModalClose   = document.getElementById('branding-modal-close');
const brandingWidth        = document.getElementById('branding-width');
const brandingHeight       = document.getElementById('branding-height');
const brandingFinalizeBtn  = document.getElementById('branding-finalize-btn');
const brandingCancelBtn    = document.getElementById('branding-cancel-btn');

let brandingFileToUpload = null;

function closeBrandingModal() {
  brandingModalOverlay.classList.remove('open');
  brandingModal.classList.remove('open');
  brandingFileToUpload = null;
  if (brandingImageInput) brandingImageInput.value = '';
}

if (brandingImageInput) {
  brandingImageInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    brandingFileToUpload = file;
    // Show modal
    brandingModalOverlay.classList.add('open');
    brandingModal.classList.add('open');
  });
}

if (brandingModalClose) brandingModalClose.addEventListener('click', closeBrandingModal);
if (brandingCancelBtn)   brandingCancelBtn.addEventListener('click', closeBrandingModal);

if (brandingFinalizeBtn) {
  brandingFinalizeBtn.addEventListener('click', async () => {
    if (!isAdminMode || !brandingFileToUpload) return;
    const w = parseInt(brandingWidth.value) || 250;
    const h = parseInt(brandingHeight.value) || 250;

    try {
      brandingModalOverlay.classList.remove('open');
      brandingModal.classList.remove('open');
      
      brandingImageLabel.textContent = `⏳ Compressing to ${w}x${h}...`;
      const compressed = await compressImage(brandingFileToUpload, w, h, 0.85);
      brandingImageLabel.textContent = `⏳ Uploading...`;
      await setDoc(doc(db, 'settings', 'branding'), { ownerLogo: compressed }, { merge: true });
      brandingImageLabel.textContent = `✅ Updated to ${w}x${h}!`;
      showToast(`Logo updated to ${w}x${h}px!`, 'success');
      setTimeout(() => brandingImageLabel.textContent = `📷 Click to change Owner Logo`, 3000);
      brandingFileToUpload = null;
    } catch(err) {
      console.error(err);
      brandingImageLabel.textContent = `❌ Upload failed`;
      showToast('Failed to update branding.', 'error');
    }
  });
}


if (addProductForm) {
  addProductForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdminMode || apfSubmitBtn.disabled) return;
    apfError.style.display = 'none';

    const name     = document.getElementById('apf-name').value.trim();
    const price    = parseFloat(document.getElementById('apf-price').value);
    const original = parseFloat(document.getElementById('apf-original').value) || null;
    const badge    = document.getElementById('apf-badge').value;
    const weight   = document.getElementById('apf-weight').value.trim();
    const serves   = document.getElementById('apf-serves').value.trim();
    const desc     = document.getElementById('apf-desc').value.trim();
    const category = document.getElementById('apf-category').value;
    const imgFile  = apfImageInput?.files[0] || null;

    if (!name || isNaN(price) || price < 0) {
      apfError.textContent   = 'Product name and a valid price are required.';
      apfError.style.display = 'block';
      return;
    }

    apfSubmitBtn.disabled    = true;
    apfSubmitBtn.textContent = 'Adding…';

    try {
      let imageUrl = _addProductCompressedImage;
      if (imgFile && !imageUrl) {
        apfSubmitBtn.textContent = 'Compressing image…';
        imageUrl = await compressImage(imgFile, 600, 600, 0.8);
      }
      
      apfSubmitBtn.textContent = 'Adding to database…';

      const data = {
        name, price, category, timestamp: serverTimestamp(),
        ...(original  && { originalPrice: original }),
        ...(badge     && { badge }),
        ...(weight    && { weight }),
        ...(serves    && { serves }),
        ...(desc      && { description: desc }),
        ...(imageUrl  && { imageUrl }),
      };

      await addDoc(collection(db, 'products'), data);

      showToast(`✅ "${name}" added to products!`, 'success');
      addProductForm.reset();
      _addProductCompressedImage = null;
      if (apfImageInput) apfImageInput.value = '';
      if (apfImagePreview) { apfImagePreview.src = ''; apfImagePreview.style.display = 'none'; }
      if (apfImageLabel)   { apfImageLabel.textContent = '📷 Click to upload image from device'; apfImageLabel.classList.remove('has-image'); }
      await loadProducts();
    } catch (err) {
      console.error('Add product error:', err);
      apfError.textContent   = 'Failed to add product. Check Firestore rules.';
      apfError.style.display = 'block';
    } finally {
      apfSubmitBtn.disabled    = false;
      apfSubmitBtn.textContent = 'Add Product';
    }
  });
}

// ── Delete product ────────────────────────────────────────────
async function deleteProduct(productId, productName) {
  if (!isAdminMode) return;
  const msg = `Delete "${productName}"? This cannot be undone.`;
  if (!confirm(msg)) return;
  try {
    await deleteDoc(doc(db, 'products', productId));
    showToast(`"${productName}" deleted.`, 'success');
    await loadProducts();
  } catch (err) {
    console.error('Delete error:', err);
    showToast('Failed to delete product.', 'error');
  }
}

// ── Edit product ──────────────────────────────────────────────
const editModalOverlay = document.getElementById('edit-modal-overlay');
const editModal        = document.getElementById('edit-modal');
const editModalClose   = document.getElementById('edit-modal-close');
const editProductForm  = document.getElementById('edit-product-form');
const editProdIdInput  = document.getElementById('edit-prod-id');
const editNameInput    = document.getElementById('edit-name');
const editPriceInput   = document.getElementById('edit-price');
const editWeightInput  = document.getElementById('edit-weight');
const editImageInput   = document.getElementById('edit-image');
const editImagePreview = document.getElementById('edit-image-preview');
const editImageLabel   = document.getElementById('edit-image-label');
const editConfirmBtn   = document.getElementById('edit-confirm-btn');
const editModalError   = document.getElementById('edit-modal-error');

function closeEditModal() {
  if (editModalOverlay) editModalOverlay.classList.remove('open');
  if (editModal) editModal.classList.remove('open');
  if (editProductForm) editProductForm.reset();
  if (editWeightInput) editWeightInput.value = '';
  if (editImagePreview) {
    editImagePreview.src = '';
    editImagePreview.style.display = 'none';
  }
  if (editImageLabel) editImageLabel.innerHTML = '📷 Click to upload new image';
  if (editModalError) editModalError.style.display = 'none';
}
if (editModalClose) editModalClose.addEventListener('click', closeEditModal);
if (editModalOverlay) editModalOverlay.addEventListener('click', closeEditModal);

if (editImageInput) {
  editImageInput.addEventListener('change', async () => {
    const file = editImageInput.files[0];
    if (!file) return;
    const compressed = await compressImage(file, 600, 600, 0.8);
    editImagePreview.src = compressed;
    editImagePreview.style.display = 'block';
    editImageLabel.textContent = `✅ ${file.name}`;
  });
}

if (editProductForm) {
  editProductForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdminMode || editConfirmBtn.disabled) return;
    if (editModalError) editModalError.style.display = 'none';

    const id = (editProdIdInput?.value || editProductForm.dataset.productId || '').trim();
    const name = editNameInput.value.trim();
    const price = parseFloat(editPriceInput.value);
    const weight = editWeightInput ? editWeightInput.value.trim() : '';
    const editCategorySelect = document.getElementById('edit-category');
    const category = editCategorySelect ? editCategorySelect.value : null;
    const imgFile = editImageInput?.files?.[0] || null;

    if (!id) {
      if (editModalError) {
        editModalError.textContent = 'Unable to identify product. Reopen Edit and try again.';
        editModalError.style.display = 'block';
      }
      return;
    }

    if (!name || isNaN(price) || price < 0) {
      if (editModalError) {
        editModalError.textContent = 'Invalid name or price.';
        editModalError.style.display = 'block';
      }
      return;
    }

    editConfirmBtn.disabled = true;
    editConfirmBtn.textContent = 'Saving…';

    try {
      let imageUrl = null;
      if (imgFile) {
        imageUrl = await compressImage(imgFile, 600, 600, 0.8);
      }

      const baseUpdates = {
        name,
        price,
        ...(imageUrl && { imageUrl }),
      };

      const updates = {
        ...baseUpdates,
        ...(editWeightInput && { weight: weight || '' }),
        ...(editCategorySelect && category && { category }),
      };

      try {
        await updateDoc(doc(db, 'products', id), updates);
      } catch (err) {
        const isNotFound = String(err?.code || '').includes('not-found');
        if (isNotFound) {
          await setDoc(doc(db, 'products', id), {
            ...updates,
            timestamp: serverTimestamp(),
          }, { merge: true });
          showToast('✅ Product created in Firestore and updated!', 'success');
          closeEditModal();
          await loadProducts();
          return;
        }

        const isPermissionDenied = String(err?.code || '').includes('permission-denied');
        if (isPermissionDenied) {
          throw new Error('permission-denied');
        }
        throw err;
      }

      showToast('✅ Product updated!', 'success');
      closeEditModal();
      await loadProducts();
    } catch (err) {
      console.error('Update error:', err);
      if (editModalError) {
        if (err.message === 'permission-denied' || String(err?.code || '').includes('permission-denied')) {
           editModalError.innerHTML = '<strong>Permission Denied by Firebase:</strong> Your Firebase Security "update" Rules for products currently do not allow editing "weight" or "category" fields. Please update your Rules in the Firebase Console to allow these fields.';
        } else {
           const errCode = err?.code ? ` (${err.code})` : '';
           editModalError.textContent = `Failed to update. Check permissions${errCode}.`;
        }
        editModalError.style.display = 'block';
      }
    } finally {
      editConfirmBtn.disabled = false;
      editConfirmBtn.textContent = '💾 Save Changes';
    }
  });
}

window.openEditModal = function(product, currentImg) {
  if (editProdIdInput) editProdIdInput.value = product.id;
  if (editProductForm) {
    editProductForm.dataset.productId = product.id;
    editProductForm.dataset.currentImage = currentImg || '';
  }
  editNameInput.value = product.name;
  editPriceInput.value = product.price || '';
  if (editWeightInput) editWeightInput.value = product.weight || '';
  const categorySelect = document.getElementById('edit-category');
  if (categorySelect) categorySelect.value = product.category === 'daily' ? 'daily' : 'regular';
  if (currentImg && editImagePreview) {
    editImagePreview.src = currentImg;
    editImagePreview.style.display = 'block';
  }
  if (editModalOverlay) editModalOverlay.classList.add('open');
  if (editModal) editModal.classList.add('open');
};

if (editConfirmBtn && editProductForm) {
  editConfirmBtn.addEventListener('click', () => {
    // Makes submit reliable even if button placement/markup differs across versions.
    if (typeof editProductForm.requestSubmit === 'function') editProductForm.requestSubmit();
  });
}

// ══════════════════════════════════════════════════════
// SECTION 3 – SHOP: Products & Cart
// ══════════════════════════════════════════════════════

const searchInput = document.getElementById('product-search');
const mobileSearchInput = document.getElementById('mobile-product-search');
const mobileSearchToggle = document.getElementById('mobile-search-toggle');
const mobileSearchBar = document.getElementById('mobile-search-bar');
const mobileClearSearch = document.getElementById('mobile-clear-search');
const categoryList = document.getElementById('categories');
const catalogHeading = document.getElementById('catalog-title');
const catalogStatus = document.getElementById('catalog-status');
const clearSearch = document.getElementById('clear-search');
const priceSort = document.getElementById('price-sort');
const availableOnly = document.getElementById('available-only');
const mobileCartBar = document.getElementById('mobile-cart-bar');
const detailDialog = document.getElementById('product-details');
const detailContent = document.getElementById('detail-content');
const menu = document.getElementById('store-menu');
const moneyWhole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const moneyDecimal = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
let selectedCategory = '';
let catalogLoaded = false;
let cartTrigger = cartToggleBtn;

function formatPrice(value) {
  if (!Number.isFinite(value)) return 'Price unavailable';
  return Number.isInteger(value) ? moneyWhole.format(value) : moneyDecimal.format(value);
}

const productCollections = [
  { id: 'chicken', label: 'Fresh Chicken' },
  { id: 'country', label: 'Country Chicken' },
  { id: 'eggs', label: 'Farm Fresh Eggs' },
  { id: 'pickles', label: 'Pickles' }
];
let visibleCategories = [];

function categoryOf(product) {
  return typeof product.category === 'string' && product.category.trim() ? product.category : 'regular';
}

function categoryLabel(category) {
  return productCollections.find(collection => collection.id === category)?.label
    ?? ({ best: 'Popular Products', offers: 'Offers', regular: 'Farm Shop', daily: 'Daily Specials' })[category]
    ?? category.replace(/[-_]/g, ' ');
}

function cardCategoryLabel(product) {
  const collectionId = poultryCollection(product);
  if (collectionId) return categoryLabel(collectionId);
  return categoryLabel(categoryOf(product));
}

function formatDisplayName(rawName) {
  const cleaned = String(rawName || 'Farm product').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned
    .split(' ')
    .map(word => {
      if (/^\(.*\)$/.test(word)) {
        const inner = word.slice(1, -1);
        return `(${inner.charAt(0).toUpperCase()}${inner.slice(1).toLowerCase()})`;
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function formatProductMeta(product) {
  const parts = [];
  const weight = String(product.weight ?? '').trim();
  if (weight) parts.push(weight);

  const pieces = String(product.pieces ?? '').trim();
  if (pieces) {
    parts.push(/^\d+$/.test(pieces) ? `${pieces} pcs` : pieces);
  }

  const serves = String(product.serves ?? '').trim();
  if (serves) {
    if (/^\d+(?:\s*-\s*\d+)?$/.test(serves)) {
      parts.push(`Serves ${serves}`);
    } else if (/^(serves|daily|for)\b/i.test(serves)) {
      parts.push(serves);
    } else {
      parts.push(`Serves ${serves}`);
    }
  }

  return parts.map(escHtml).join(' · ');
}

function productPrice(product) {
  if (product.price === '' || product.price == null) return null;
  const value = Number(product.price);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function hasOffer(product) {
  const price = productPrice(product);
  const original = Number(product.originalPrice);
  return price !== null && Number.isFinite(original) && original > price;
}

function isAvailable(product) {
  return productPrice(product) !== null && product.available !== false && product.inStock !== false
    && (product.stock == null || !(Number(product.stock) <= 0));
}

function poultryCollection(product) {
  const text = [product.name, categoryOf(product)].join(' ').replace(/[_-]/g, ' ');
  if (/\bpickles?\b/i.test(text)) return 'pickles';
  if (/\beggs?\b/i.test(text)) return 'eggs';
  if (/\b(?:country|natu kodi|sonali|desi)\b/i.test(text)) return 'country';
  if (/\b(?:chicken|keema|boneless|drumsticks?)\b/i.test(text)) return 'chicken';
  return '';
}

function matchesCategory(product, category) {
  if (category === 'best') return /^best(?: seller)?$/i.test(product.badge || '');
  if (category === 'offers') return hasOffer(product);
  return poultryCollection(product) === category || categoryOf(product) === category;
}

function hasStockInfo(product) {
  return typeof product.available === 'boolean' || typeof product.inStock === 'boolean'
    || (product.stock != null && Number.isFinite(Number(product.stock)));
}

function openCart(event) {
  cartTrigger = event?.currentTarget || cartToggleBtn;
  if (!cartSidebar.open) cartSidebar.showModal();
}

function closeCart() {
  cartSidebar.close();
}

cartToggleBtn.addEventListener('click', openCart);
for (const id of ['mobile-cart', 'view-cart', 'footer-cart']) {
  document.getElementById(id)?.addEventListener('click', openCart);
}
cartCloseBtn.addEventListener('click', closeCart);
document.getElementById('continue-shopping').addEventListener('click', closeCart);
cartSidebar.addEventListener('close', () => {
  if (!checkoutOpen) cartTrigger.focus();
});
cartSidebar.addEventListener('click', event => {
  if (event.target === cartSidebar) {
    const rect = cartSidebar.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right) closeCart();
  }
});

const storeMenu = bootstrap.Offcanvas.getOrCreateInstance(menu);
let menuTrigger;
document.querySelectorAll('[data-more]').forEach(button => {
  button.setAttribute('aria-controls', 'store-menu');
  button.addEventListener('click', () => {
    menuTrigger = button;
    storeMenu.show(button);
  });
});
menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => storeMenu.hide()));
menu.addEventListener('hidden.bs.offcanvas', () => menuTrigger?.focus({ preventScroll: true }));
document.getElementById('copyright-year').textContent = new Date().getFullYear();

function syncSearchInputs(value, source) {
  if (searchInput && source !== searchInput) searchInput.value = value;
  if (mobileSearchInput && source !== mobileSearchInput) mobileSearchInput.value = value;
  if (clearSearch) clearSearch.hidden = !value;
  if (mobileClearSearch) mobileClearSearch.hidden = !value;
}

function updateSearch(source) {
  const value = source?.value ?? searchInput?.value ?? mobileSearchInput?.value ?? '';
  syncSearchInputs(value, source);
  if (catalogLoaded) renderCatalog();
}

document.getElementById('store-search')?.addEventListener('submit', event => {
  event.preventDefault();
  document.getElementById('shop').scrollIntoView({ behavior: 'smooth' });
});
document.getElementById('mobile-store-search')?.addEventListener('submit', event => {
  event.preventDefault();
  document.getElementById('shop').scrollIntoView({ behavior: 'smooth' });
});

searchInput?.addEventListener('input', () => updateSearch(searchInput));
mobileSearchInput?.addEventListener('input', () => updateSearch(mobileSearchInput));

clearSearch?.addEventListener('click', () => {
  syncSearchInputs('', null);
  searchInput?.focus();
  if (catalogLoaded) renderCatalog();
});
mobileClearSearch?.addEventListener('click', () => {
  syncSearchInputs('', null);
  mobileSearchInput?.focus();
  if (catalogLoaded) renderCatalog();
});

mobileSearchToggle?.addEventListener('click', () => {
  if (!mobileSearchBar) return;
  const isOpen = !mobileSearchBar.hidden;
  mobileSearchBar.hidden = isOpen;
  mobileSearchToggle.setAttribute('aria-expanded', String(!isOpen));
  if (!isOpen) mobileSearchInput?.focus();
});

priceSort.addEventListener('change', renderCatalog);
availableOnly.addEventListener('change', renderCatalog);

document.querySelectorAll('[data-footer-category]').forEach(button => {
  button.addEventListener('click', () => {
    selectCategory(button.dataset.footerCategory, true);
  });
});

function selectCategory(category, shouldScroll = false) {
  selectedCategory = category;
  syncSearchInputs('', null);
  if (catalogLoaded) renderCatalog();
  if (shouldScroll) {
    document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' });
  }
}

const storeHeader = document.querySelector('.store-header');
const compactHeader = () => storeHeader.classList.toggle('is-compact', window.scrollY > 120);
window.addEventListener('scroll', compactHeader, { passive: true });
compactHeader();

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', loadProducts);
} else {
  loadProducts();
}

async function loadProducts() {
  productContainer.setAttribute('aria-busy', 'true');
  try {
    const snap = await getDocs(collection(db, 'products'));
    catalogLoaded = true;
    productsCache = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    buildCategoryNavigation();
    renderCatalog();
  } catch (error) {
    console.error('Error loading products:', error);
    catalogLoaded = false;
    document.getElementById('catalog-tools').hidden = true;
    catalogStatus.textContent = '';
    productContainer.innerHTML = '<p class="catalog-empty" role="alert">Products are temporarily unavailable. <button class="farm-button secondary" type="button">Try again</button></p>';
    productContainer.querySelector('button').addEventListener('click', loadProducts);
  } finally {
    productContainer.setAttribute('aria-busy', 'false');
  }
}

function buildCategoryNavigation() {
  const primary = productCollections.map(collection => collection.id);
  const extra = [...new Set(productsCache.map(categoryOf))]
    .filter(category => !['regular', 'daily', ...primary].includes(category)
      && productsCache.some(product => categoryOf(product) === category && !poultryCollection(product)));
  visibleCategories = [...primary, ...extra];

  if (selectedCategory && !visibleCategories.includes(selectedCategory)) selectedCategory = '';
  document.getElementById('catalog-tools').hidden = !productsCache.length;
  document.getElementById('availability-filter').hidden = !productsCache.some(hasStockInfo);
  if (document.getElementById('availability-filter').hidden) availableOnly.checked = false;
  categoryList.replaceChildren();

  const chipCategories = ['', ...visibleCategories];
  for (const category of chipCategories) {
    const label = category ? categoryLabel(category) : 'All Products';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-chip';
    button.dataset.category = category;
    button.textContent = label;
    button.addEventListener('click', () => selectCategory(category, false));
    categoryList.append(button);
  }
}

function renderCatalog() {
  const term = (searchInput?.value ?? mobileSearchInput?.value ?? '').trim().toLowerCase();
  const sort = priceSort.value;
  const items = productsCache.filter(product =>
    (!selectedCategory || matchesCategory(product, selectedCategory))
    && (!availableOnly.checked || isAvailable(product))
    && [product.name, product.description, product.weight, cardCategoryLabel(product)]
      .some(value => String(value ?? '').toLowerCase().includes(term)));

  if (sort) {
    items.sort((left, right) => {
      const first = productPrice(left);
      const second = productPrice(right);
      if (first === null) return second === null ? 0 : 1;
      if (second === null) return -1;
      return sort === 'asc' ? first - second : second - first;
    });
  }

  for (const button of document.querySelectorAll('[data-category]')) {
    button.setAttribute('aria-pressed', String(button.dataset.category === selectedCategory));
  }

  if (catalogHeading) {
    catalogHeading.textContent = 'Fresh From Our Farm';
  }
  const countLabel = `${items.length} ${items.length === 1 ? 'product' : 'products'}`;
  if (term) {
    catalogStatus.textContent = `${countLabel} matching "${term}"`;
  } else if (selectedCategory) {
    catalogStatus.textContent = `${countLabel} in ${categoryLabel(selectedCategory)}`;
  } else {
    catalogStatus.textContent = `Showing ${countLabel}`;
  }

  productContainer.replaceChildren();
  if (!items.length) {
    productContainer.innerHTML = '<div class="catalog-empty"><p>No products match your selection. Try another search or select All Products.</p></div>';
  } else {
    productContainer.append(...items.map(buildCard));
  }
  syncQuantities();
}

function productImage(product, className) {
  const image = document.createElement('img');
  image.className = className;
  image.src = getProductImage(product);
  image.alt = formatDisplayName(product.name || 'Farm product');
  image.loading = 'lazy';
  image.decoding = 'async';
  image.width = 800;
  image.height = 600;
  image.addEventListener('error', () => {
    image.src = DEFAULT_IMG;
    image.classList.add('image-fallback');
  }, { once: true });
  if (image.getAttribute('src') === DEFAULT_IMG) image.classList.add('image-fallback');
  return image;
}

function pricing(product) {
  const price = productPrice(product);
  const original = Number(product.originalPrice);
  const priceHtml = price === null ? 'Price unavailable' : formatPrice(price);
  return `<div class="prod-pricing"><strong>${priceHtml}</strong>${hasOffer(product) ? `<s>${formatPrice(original)}</s>` : ''}</div>`;
}

function buildCard(product) {
  const card = document.createElement('article');
  card.className = 'product-card';
  const displayName = formatDisplayName(product.name || 'Farm product');
  const nameEsc = escHtml(displayName);
  const catText = escHtml(cardCategoryLabel(product));
  const meta = formatProductMeta(product);
  const price = productPrice(product);
  const original = Number(product.originalPrice);
  const discount = hasOffer(product) ? Math.round((1 - price / original) * 100) : 0;
  const available = isAvailable(product);
  const availabilityLabel = available ? 'Available' : price === null ? 'Price unavailable' : 'Sold out';

  card.innerHTML = `
    <div class="product-media">
      <button class="product-photo" type="button" aria-label="View ${nameEsc}"></button>
      ${discount > 0 ? `<span class="offer-label discount-badge">${discount}% OFF</span>` : ''}
    </div>
    <div class="prod-info">
      <span class="product-category-label">${catText}</span>
      <button class="prod-name" type="button" title="${nameEsc}">${nameEsc}</button>
      <p class="prod-meta">${meta || ''}</p>
      ${pricing(product)}
      <p class="availability" data-available="${available}">
        <span class="avail-dot" aria-hidden="true"></span>${availabilityLabel}
      </p>
      <div class="product-quantity"></div>
    </div>`;

  card.querySelector('.product-photo').append(productImage(product, 'prod-img'));
  card.querySelectorAll('.product-photo, .prod-name').forEach(button => button.addEventListener('click', () => openProduct(product)));
  setupQuantity(card.querySelector('.product-quantity'), product);

  if (isAdminMode) {
    const actions = document.createElement('div');
    actions.className = 'product-management';
    actions.innerHTML = '<button type="button">Edit</button><button type="button">Delete</button>';
    actions.children[0].addEventListener('click', () => window.openEditModal(product, product.imageUrl || product.image || getProductImage(product)));
    actions.children[1].addEventListener('click', () => deleteProduct(product.id, product.name));
    card.append(actions);
  }
  return card;
}

function openProduct(product) {
  const displayName = formatDisplayName(product.name || 'Farm product');
  const name = escHtml(displayName);
  const description = escHtml(product.description || product.desc || '');
  const meta = formatProductMeta(product);
  const price = productPrice(product);
  const original = Number(product.originalPrice);
  const discount = hasOffer(product) ? Math.round((1 - price / original) * 100) : 0;

  detailContent.innerHTML = `<div class="detail-layout"><div class="detail-photo"></div><div class="detail-info">
    <span class="product-category-label">${escHtml(cardCategoryLabel(product))}</span>
    <h2 id="detail-title">${name}</h2>
    ${meta ? `<p class="detail-meta">${meta}</p>` : ''}
    ${description ? `<p class="detail-desc">${description}</p>` : ''}
    <div class="detail-price-row">${pricing(product)}${discount > 0 ? `<span class="offer-label">${discount}% OFF</span>` : ''}</div>
    <p class="availability" data-available="${isAvailable(product)}"><span class="avail-dot" aria-hidden="true"></span>${isAvailable(product) ? 'Available to order' : 'Unavailable'}</p>
    <div class="product-quantity detail-action"></div></div></div>`;
  detailContent.querySelector('.detail-photo').append(productImage(product, 'detail-image'));
  setupQuantity(detailContent.querySelector('.product-quantity'), product);
  const related = productsCache.filter(item => item.id !== product.id && poultryCollection(item) === poultryCollection(product)).slice(0, 3);
  if (related.length) {
    const list = document.createElement('section');
    list.className = 'related-products';
    list.innerHTML = '<h3>Related Products</h3><div></div>';
    for (const item of related) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = formatDisplayName(item.name);
      button.addEventListener('click', () => openProduct(item));
      list.lastElementChild.append(button);
    }
    detailContent.append(list);
  }
  syncQuantities();
  if (!detailDialog.open) detailDialog.showModal();
  else detailDialog.scrollTop = 0;
}

function setupQuantity(container, product) {
  container.dataset.productId = product.id;
  const available = isAvailable(product);
  container.innerHTML = `<button class="farm-button add-product" type="button" ${available ? '' : 'disabled'}>
      <svg class="btn-bag-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M8 1a2.5 2.5 0 0 1 2.5 2.5V4h-5v-.5A2.5 2.5 0 0 1 8 1m3.5 3v-.5a3.5 3.5 0 1 0-7 0V4H1v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V4zM2 5h12v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/></svg>
      <span>${available ? 'Add to Cart' : 'Sold Out'}</span>
    </button>
    <div class="quantity-stepper" hidden><button type="button" aria-label="Decrease quantity">&#8722;</button><output aria-label="Quantity"></output><button type="button" aria-label="Increase quantity">+</button></div>`;
  container.querySelector('.add-product').addEventListener('click', () => addToCart(product));
  const stepper = container.querySelector('.quantity-stepper');
  stepper.firstElementChild.addEventListener('click', () => {
    const index = cart.findLastIndex(item => item.productId === product.id);
    if (index !== -1) removeFromCart(index);
  });
  stepper.lastElementChild.addEventListener('click', () => addToCart(product));
}

function syncQuantities() {
  const counts = new Map();
  for (const item of cart) counts.set(item.productId, (counts.get(item.productId) || 0) + 1);
  document.querySelectorAll('.product-quantity').forEach(control => {
    const quantity = counts.get(control.dataset.productId) || 0;
    const addButton = control.querySelector('.add-product');
    const stepper = control.querySelector('.quantity-stepper');
    const focused = control.contains(document.activeElement);
    addButton.hidden = quantity > 0;
    stepper.hidden = !quantity;
    stepper.querySelector('output').textContent = quantity;
    if (focused && document.activeElement.closest('[hidden]')) {
      (quantity ? stepper.lastElementChild : addButton).focus();
    }
  });
}

function addToCart(product) {
  if (!isAvailable(product)) return;
  const quantity = cart.filter(item => item.productId === product.id).length;
  const stock = Number(product.stock);
  if (product.stock != null && Number.isFinite(stock) && quantity + 1 > stock) {
    showToast('Available quantity already in your cart.', 'error');
    return;
  }
  cart.push({ productId: product.id, name: product.name, price: productPrice(product), img: getProductImage(product) });
  updateCartBadge();
  renderCartItems(product.id);
}

function removeFromCart(index) {
  const [item] = cart.splice(index, 1);
  updateCartBadge();
  renderCartItems(item?.productId);
}

function updateCartBadge() {
  const total = formatPrice(cart.reduce((sum, item) => sum + item.price, 0));
  const count = `${cart.length} ${cart.length === 1 ? 'item' : 'items'}`;
  cartCountBadge.textContent = cart.length;
  const headerCartTotal = document.getElementById('header-cart-total');
  if (headerCartTotal) headerCartTotal.textContent = total;
  const mobileCartSummary = document.getElementById('mobile-cart-summary');
  if (mobileCartSummary) mobileCartSummary.textContent = `${count} · ${total}`;
  cartToggleBtn.setAttribute('aria-label', `Open cart, ${count}, ${total}`);
  if (mobileCartBar) mobileCartBar.hidden = !cart.length;
  cartTotalEl.textContent = total;
  document.getElementById('cart-final-total').textContent = total;
  const mobileCount = document.getElementById('mobile-count');
  if (mobileCount) mobileCount.textContent = cart.length || '';
  syncQuantities();
}

function renderCartItems(focusProduct) {
  const focusAction = cartItemsWrap.contains(document.activeElement) ? document.activeElement.dataset.action : '';
  cartItemsWrap.querySelectorAll('.cart-item').forEach(element => element.remove());
  cartEmptyMsg.hidden = cart.length > 0;
  placeOrderBtn.disabled = !cart.length;
  const groups = new Map();
  for (const item of cart) {
    const group = groups.get(item.productId) || { item, count: 0, total: 0 };
    group.count++;
    group.total += item.price;
    groups.set(item.productId, group);
  }
  for (const { item, count, total } of groups.values()) {
    const product = productsCache.find(product => product.id === item.productId);
    const row = document.createElement('div');
    row.className = 'cart-item';
    row.innerHTML = `<div class="ci-info"><p class="ci-name">${escHtml(formatDisplayName(item.name))}</p><p class="ci-price">${formatPrice(total)}</p>
      <div class="quantity-stepper"><button type="button" data-action="decrease" aria-label="Decrease quantity">&#8722;</button><output aria-label="Quantity">${count}</output><button type="button" data-action="increase" aria-label="Increase quantity">+</button></div></div>
      <button class="ci-remove" data-action="remove" type="button" aria-label="Remove ${escHtml(item.name)}">&times;</button>`;
    row.prepend(productImage({ name: item.name, imageUrl: item.img }, 'cart-thumbnail'));
    row.querySelector('[data-action="increase"]').disabled = !product || !isAvailable(product);
    row.querySelector('[data-action="increase"]').addEventListener('click', () => addToCart(product));
    row.querySelector('[data-action="decrease"]').addEventListener('click', () => removeFromCart(cart.findLastIndex(entry => entry.productId === item.productId)));
    row.querySelector('[data-action="remove"]').addEventListener('click', () => {
      cart = cart.filter(entry => entry.productId !== item.productId);
      updateCartBadge();
      renderCartItems(item.productId);
    });
    cartItemsWrap.append(row);
    if (focusAction && focusProduct === item.productId) row.querySelector(`[data-action="${focusAction}"]`).focus();
  }
  if (focusAction && !groups.has(focusProduct)) cartCloseBtn.focus();
}

// ── Order details modal refs ──────────────────────────────────
const orderModal        = document.getElementById('order-modal');
const orderModalClose   = document.getElementById('order-modal-close');
const orderDetailsForm  = document.getElementById('order-details-form');
const orderConfirmBtn   = document.getElementById('order-confirm-btn');
const orderModalError   = document.getElementById('order-modal-error');
const custNameInput     = document.getElementById('cust-name');
const custMobileInput   = document.getElementById('cust-mobile');
const custAddressInput  = document.getElementById('cust-address');

const checkout = bootstrap.Modal.getOrCreateInstance(orderModal);
let checkoutOpen = false;
let submittingOrder = false;
let orderPlaced = false;
const confirmation = document.getElementById('order-confirmation');

function openOrderModal() {
  const count = cart.length;
  document.getElementById('checkout-summary').textContent = [`${count} ${count === 1 ? 'item' : 'items'}`, cartTotalEl.textContent, 'Payment at delivery'].join(' \u00b7 ');
  orderModalError.style.display = 'none';
  checkoutOpen = true;
  closeCart();
  checkout.show();
}

orderModal.addEventListener('shown.bs.modal', () => {
  orderConfirmBtn.disabled = false;
  custNameInput.focus();
});
orderModal.addEventListener('hide.bs.modal', event => {
  if (submittingOrder && !orderPlaced) event.preventDefault();
});
orderModal.addEventListener('hidden.bs.modal', () => {
  checkoutOpen = false;
  orderConfirmBtn.disabled = true;
  if (orderPlaced) {
    orderPlaced = false;
    confirmation.showModal();
  } else if (cart.length) {
    openCart({ currentTarget: cartTrigger });
  } else {
    cartTrigger.focus();
  }
});
confirmation.addEventListener('close', () => {
  (cartTrigger.offsetWidth ? cartTrigger : cartToggleBtn).focus();
});

placeOrderBtn.addEventListener('click', () => {
  if (cart.length) openOrderModal();
});

// Step 2: submitting the form places the actual order
orderDetailsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submittingOrder || !cart.length || orderConfirmBtn.disabled) return;
  orderModalError.style.display = 'none';

  const name    = custNameInput.value.trim();
  const mobile  = custMobileInput.value.trim();
  const address = custAddressInput.value.trim();

  if (!name || !mobile || !address) {
    orderModalError.textContent   = 'Please fill in all fields.';
    orderModalError.style.display = 'block';
    [custNameInput, custMobileInput, custAddressInput].find(input => !input.value.trim())?.focus();
    return;
  }
  if (!/^\d{10}$/.test(mobile)) {
    orderModalError.textContent   = 'Enter a valid 10-digit mobile number.';
    orderModalError.style.display = 'block';
    custMobileInput.focus();
    return;
  }

  submittingOrder = true;
  orderModalClose.disabled = true;
  orderConfirmBtn.disabled    = true;
  orderConfirmBtn.textContent = 'Placing Order…';
  const pendingMessage = setTimeout(() => {
    orderConfirmBtn.textContent = 'Waiting for connection…';
  }, 5000);

  const total = cart.reduce((s, i) => s + i.price, 0);
  const items = cart.map(c => ({ productId: c.productId, name: c.name, price: c.price }));

  try {
    const docRef = await addDoc(collection(db, 'orders'), {
      customer_name:    name,
      customer_mobile:  mobile,
      customer_address: address,
      customer_id:  'guest',
      items,
      total_amount: total,
      paid_status:  'Pending',
      order_status: 'Pending',
      timestamp:    serverTimestamp()
    });

    try {
      localStorage.setItem('lastOrderId', docRef.id);
      startLastOrderListener(docRef.id);
    } catch (error) {
      console.warn('Order tracking unavailable:', error);
    }

    // Play bell sound and synthesize voice
    try {
      const msg = new SpeechSynthesisUtterance("Your order is placed successfully!");
      window.speechSynthesis.speak(msg);

      const bellAudio = new Audio('https://actions.google.com/sounds/v1/doors/store_door_chime.ogg');
      bellAudio.play().catch(e => console.warn('Bell audio blocked:', e));
    } catch(err) { 
      console.warn('Audio blocked or not supported'); 
    }

    showToast('Order placed successfully.', 'success');
    
    // Auto-open WhatsApp for the customer to notify the store
    const waText = `Hello RK FARMS! 🐔
I just placed a new order on your website.

*Name:* ${name}
*Mobile:* ${mobile}
*Address:* ${address}

*Total Amount:* ₹${total.toFixed(2)}

Please confirm my order.`;
    const storePhone = "919290053193"; // Using primary founder number
    const waUrl = `https://wa.me/${storePhone}?text=${encodeURIComponent(waText)}`;
    
    cart = [];
    updateCartBadge();
    renderCartItems();
    closeCart();
    
    orderDetailsForm.reset();
    confirmation.querySelector('a').href = waUrl;
    orderPlaced = true;
    checkout.hide();
  } catch (err) {
    console.error('Order error:', err);
    orderModalError.textContent   = 'Failed to place order. Please try again.';
    orderModalError.style.display = 'block';
  } finally {
    clearTimeout(pendingMessage);
    submittingOrder = false;
    orderModalClose.disabled = false;
    orderConfirmBtn.disabled = false;
    orderConfirmBtn.textContent = 'Confirm Order';
  }
});

// ── Rating System Logic ───────────────────────────────────────
const ratingModalOverlay = document.getElementById('rating-modal-overlay');
const ratingModal        = document.getElementById('rating-modal');
const ratingModalClose   = document.getElementById('rating-modal-close');
const ratingForm         = document.getElementById('rating-form');
const starContainer      = document.getElementById('star-rating-container');
const ratingSubmitBtn    = document.getElementById('rating-submit-btn');

let selectedRating = 0;
let lastOrderUnsub = null;

function openRatingModal() {
  ratingModalOverlay.classList.add('open');
  ratingModal.classList.add('open');
}

function closeRatingModal() {
  ratingModalOverlay.classList.remove('open');
  ratingModal.classList.remove('open');
  // Mark as "skipped this session" so it won't re-open on same tab
  sessionStorage.setItem('ratingSkipped', '1');
}

if (ratingModalClose) ratingModalClose.addEventListener('click', closeRatingModal);
if (ratingModalOverlay) ratingModalOverlay.addEventListener('click', closeRatingModal);

// Star click/touch handler
if (starContainer) {
  const stars = starContainer.querySelectorAll('span');
  
  function updateStars(rating) {
    stars.forEach(s => {
      if (parseInt(s.dataset.value) <= rating) {
        s.classList.add('active');
      } else {
        s.classList.remove('active');
      }
    });
  }

  stars.forEach(star => {
    // Standard click
    star.addEventListener('click', (e) => {
      e.preventDefault();
      selectedRating = parseInt(star.dataset.value);
      updateStars(selectedRating);
    });

    // Hover effects for desktop
    star.addEventListener('mouseenter', () => {
      updateStars(parseInt(star.dataset.value));
    });
    
    star.addEventListener('mouseleave', () => {
      updateStars(selectedRating);
    });

    // Instant touch support for mobile (bypasses click delay)
    star.addEventListener('touchstart', (e) => {
      e.preventDefault(); // Prevents simulated click later
      selectedRating = parseInt(star.dataset.value);
      updateStars(selectedRating);
    }, { passive: false });
  });
}

if (ratingForm) {
  ratingForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (selectedRating === 0) {
      showToast('Please select a star rating!', 'error');
      return;
    }
    const orderId = localStorage.getItem('lastOrderId');
    const comment = document.getElementById('rating-comment').value.trim();

    ratingSubmitBtn.disabled = true;
    ratingSubmitBtn.textContent = 'Submitting...';

    try {
      await updateDoc(doc(db, 'orders', orderId), {
        rating: selectedRating,
        rating_comment: comment,
        rated: true
      });
      showToast('Thank you for your rating! ❤️', 'success');
      localStorage.removeItem('lastOrderId'); // Clear once rated
      closeRatingModal();
    } catch (err) {
      console.error('Rating error:', err);
      showToast('Failed to save rating.', 'error');
      ratingSubmitBtn.disabled = false;
      ratingSubmitBtn.textContent = 'Send My Rating';
    }
  });
}

function startLastOrderListener(forceId = null) {
  const orderId = forceId || localStorage.getItem('lastOrderId');
  if (!orderId) return;

  if (lastOrderUnsub) lastOrderUnsub();

  lastOrderUnsub = onSnapshot(doc(db, 'orders', orderId), (snapshot) => {
    if (!snapshot.exists()) return;
    const data = snapshot.data();
    
    // If marked as Prepared (Delivered) and not yet rated
    if (data.order_status === 'Prepared' && !data.rated) {
      openRatingModal();
      if (lastOrderUnsub) { 
        lastOrderUnsub(); 
        lastOrderUnsub = null; 
      }
    }
  });
}

// Initial live-order listener (fires when worker marks order as Prepared)
startLastOrderListener();

// ── Auto-show rating on page re-open ────────────────────────
// If the customer had an order last session that wasn't rated yet,
// ask them again when they re-open the page.
(async () => {
  const orderId  = localStorage.getItem('lastOrderId');
  const skipped  = sessionStorage.getItem('ratingSkipped');
  if (!orderId || skipped) return; // nothing pending or already skipped this tab

  try {
    const snap = await getDoc(doc(db, 'orders', orderId));
    if (!snap.exists()) { localStorage.removeItem('lastOrderId'); return; }
    const data = snap.data();
    if (data.rated) { localStorage.removeItem('lastOrderId'); return; } // already rated

    // Show rating modal after a short warm-up delay
    setTimeout(() => openRatingModal(), 1500);
  } catch (e) {
    console.warn('Rating auto-check failed:', e);
  }
})();

// Utilities
function escHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function showToast(msg, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className   = `show ${type}`;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { toast.className = ''; }, 3000);
}
