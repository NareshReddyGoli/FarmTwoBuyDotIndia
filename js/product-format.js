// Shared display formatters and local image fallback helpers (never mutates Firestore records)

const PRODUCT_PHOTOS = new Map([
  ['chicken curry cut', 'curry-cut'],
  ['original chicken curry cut', 'curry-cut'],
  ['natu kodi eggs', 'country-eggs'],
  ['farm fresh classic eggs', 'country-eggs'],
  ['sonali natu kodi chicken', 'sonali-chicken'],
  ['sonali original natu kodi chicken', 'sonali-chicken'],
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

export const DEFAULT_PRODUCT_IMG = 'images/logo.jpg';

const moneyWhole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const moneyDecimal = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatPrice(value) {
  if (!Number.isFinite(value)) return 'Price unavailable';
  return Number.isInteger(value) ? moneyWhole.format(value) : moneyDecimal.format(value);
}

export function formatDisplayName(rawName) {
  const cleaned = String(rawName || 'Farm product')
    .replace(/[_]+/g, ' ')
    .replace(/\boriginsl\b/gi, 'original')
    .replace(/\s+/g, ' ')
    .trim();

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

export function formatMeasurement(rawWeight) {
  const text = String(rawWeight ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';

  const gramMatch = text.match(/^(\d+(?:\.\d+)?)\s*(?:g|gr|gm|gms|gram|grams)\.?$/i);
  if (gramMatch) {
    const grams = parseFloat(gramMatch[1]);
    if (Number.isFinite(grams) && grams >= 1000 && grams % 100 === 0) {
      const kg = grams / 1000;
      return `${Number.isInteger(kg) ? kg : kg.toFixed(1)} kg`;
    }
    return `${gramMatch[1]} g`;
  }

  const kgMatch = text.match(/^(\d+(?:\.\d+)?)\s*(?:kg|kgs|kilo|kilos)\.?$/i);
  if (kgMatch) {
    return `${kgMatch[1]} kg`;
  }

  const pcsMatch = text.match(/^(\d+)\s*(?:pc|pcs|piece|pieces)\.?$/i);
  if (pcsMatch) {
    return `${pcsMatch[1]} pcs`;
  }

  const mlMatch = text.match(/^(\d+(?:\.\d+)?)\s*(?:ml)\.?$/i);
  if (mlMatch) {
    return `${mlMatch[1]} ml`;
  }

  return text;
}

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

export function getProductImage(product) {
  const name = String(product?.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const source = product?.imageUrl || product?.image;
  const localPhoto = matchProductPhotoKey(name) || LEGACY_PHOTOS.get(source);
  if (isValidRemoteOrRelativeUrl(source) && !LEGACY_PHOTOS.has(source) && !source.endsWith('logo.jpg')) {
    return source;
  }
  return localPhoto ? `images/${localPhoto}.webp` : DEFAULT_PRODUCT_IMG;
}
