import {
  brandCatalog,
  getBrandNetworkLinks,
  getPublicBrandSites,
} from 'meathill-brand';

const sites = getPublicBrandSites();

export const brandNetwork = {
  allProductsUrl: brandCatalog.directoryUrl,
  organization: brandCatalog.organization,
  sites,
  footerLinks: getBrandNetworkLinks('minesweeper'),
};

export const BRAND_SWITCHER_COPY = {
  zh: { network: '产品网络', current: '当前站点', all: '全部产品' },
  en: { network: 'Apps', current: 'Current', all: 'All Products' },
  es: { network: 'Productos', current: 'Actual', all: 'Todos los productos' },
  ru: { network: 'Продукты', current: 'Текущий', all: 'Все продукты' },
  vi: { network: 'Sản phẩm', current: 'Hiện tại', all: 'Tất cả sản phẩm' },
  de: { network: 'Produkte', current: 'Aktuell', all: 'Alle Produkte' },
  pt: { network: 'Produtos', current: 'Atual', all: 'Todos os produtos' },
  fr: { network: 'Produits', current: 'Actuel', all: 'Tous les produits' },
};

export function getBrandSwitcherCopy(locale) {
  return BRAND_SWITCHER_COPY[locale] ?? BRAND_SWITCHER_COPY.en;
}

const ZH_FOOTER_COPY = {
  privacy: '隐私政策',
  terms: '服务条款',
  about: '关于我们',
  contact: '联系方式',
  nav: '产品网络',
  all: '全部产品',
  tagline: '边玩边学。',
};

const EN_FOOTER_COPY = {
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
  about: 'About',
  contact: 'Contact',
  nav: 'Product network',
  all: 'All Products',
  tagline: 'Learn while playing.',
};

export function getBrandFooterCopy(locale) {
  const base = locale === 'zh' ? ZH_FOOTER_COPY : EN_FOOTER_COPY;
  return {
    ...base,
    legalLinks: [
      { href: 'https://meathill.com/privacy', label: base.privacy },
      { href: 'https://meathill.com/terms', label: base.terms },
      { href: 'https://meathill.com/about', label: base.about },
      { href: 'https://meathill.com/contact', label: base.contact },
    ],
  };
}
