/**
 * Centralized Shopee DOM selectors with semantic/structural fallbacks.
 * Update this module when Shopee's storefront markup changes.
 */
export const SHOPEE_SELECTORS = {
  search: {
    resultListContainers: [
      'ul.shopee-search-item-result__items',
      '[data-sqe="search-item-result-list"]',
      'main ul[class*="search-item-result"]',
    ],
    itemCards: [
      'li.shopee-search-item-result__item',
      '[data-sqe="item"]',
      'ul.shopee-search-item-result__items > li',
    ],
    itemLink: [
      'a[data-sqe="link"]',
      'a[href*="-i."]',
      'a[href*="/product/"]',
    ],
    itemName: [
      '[data-sqe="name"]',
      'div[class*="line-clamp"]',
      'a[href*="-i."] div[style*="line-clamp"]',
    ],
    itemPrice: [
      'span[class*="price"]',
      '[data-sqe="price"]',
    ],
    itemSold: [
      'div[class*="sold"]',
      'span:has-text("Đã bán")',
    ],
    itemLocation: [
      'div[class*="location"]',
      '[data-sqe="location"]',
    ],
    nextPageButton: [
      'button.shopee-icon-button--right',
      'a.shopee-icon-button--right',
      'nav[aria-label*="pagination"] button:last-of-type',
      '.shopee-page-controller button:last-child',
    ],
    endOfListMarkers: [
      '.shopee-search-empty-result-section',
      ':text("Không tìm thấy kết quả nào")',
      ':text("Bạn đã xem hết")',
    ],
  },

  product: {
    mainContainer: [
      'div.product-briefing',
      'main [class*="product-briefing"]',
      'main',
    ],
    title: [
      'h1',
      'div[class*="product-briefing"] span[class*="title"]',
      '[data-testid="pdp-product-title"]',
    ],
    priceCurrent: [
      'div[class*="product-briefing"] div[class*="price"] > div:not([class*="original"])',
      'div[class*="pqTWkA"]',
      'div[class*="G27FPf"]',
    ],
    priceOriginal: [
      'div[class*="product-briefing"] del',
      'div[class*="original-price"]',
    ],
    discountBadge: [
      'div[class*="product-briefing"] div[class*="discount"]',
      'span:has-text("GIẢM")',
    ],
    rating: [
      'div[class*="product-briefing"] div[class*="rating"]',
    ],
    soldCount: [
      'div[class*="product-briefing"] div:has-text("Đã bán")',
    ],
    stockText: [
      'div:has-text("sản phẩm có sẵn")',
      'div[class*="quantity"] + div',
    ],
    breadcrumbs: [
      'div[class*="breadcrumb"] a',
      'nav[aria-label="breadcrumb"] a',
    ],
    description: [
      'div[class*="product-detail"] div:has-text("MÔ TẢ SẢN PHẨM") ~ div',
      'section:has-text("MÔ TẢ SẢN PHẨM")',
      'div[class*="description"]',
    ],
    specificationsRows: [
      'div:has-text("CHI TIẾT SẢN PHẨM") ~ div > div',
      'section:has-text("CHI TIẾT SẢN PHẨM") div[class*="row"]',
    ],
    galleryImages: [
      'div[class*="product-briefing"] img[src*="susercontent"], div[class*="product-briefing"] img[src*="shopee"]',
      'img[class*="product"]',
    ],
    videoElements: [
      'video source',
      'video[src]',
    ],
  },

  shop: {
    container: [
      'div[class*="page-product__shop"]',
      'section[class*="shop"]',
    ],
    name: [
      'div[class*="page-product__shop"] div[class*="shop-name"]',
      'a[href*="/shop/"] div',
    ],
    link: [
      'div[class*="page-product__shop"] a[href]',
    ],
  },

  variants: {
    groupContainer: [
      'div[class*="product-briefing"] div[class*="flex"][class*="items-center"]:has(button)',
      'section[class*="variation"]',
    ],
    groupLabel: [
      'h3',
      'label',
      'div:first-child',
    ],
    optionButton: [
      'button.product-variation',
      'button[aria-label]',
      'button[role="radio"]',
      'button',
    ],
    disabledClassPatterns: [
      'product-variation--disabled',
      'disabled',
      'unavailable',
    ],
    selectedClassPatterns: [
      'product-variation--selected',
      'selected',
      'active',
    ],
  },

  sessionGuards: {
    loginUrlPatterns: ['/buyer/login', '/buyer/signup', 'accounts.shopee'],
    captchaTextPatterns: [
      'xác minh',
      'verify',
      'captcha',
      'trượt để hoàn thành',
      'slide to complete',
      'kiểm tra bảo mật',
      'security check',
      'please try again later',
      "verification can't be completed",
    ],
    rateLimitTextPatterns: [
      'truy cập bất thường',
      'unusual traffic',
      'quá nhiều yêu cầu',
      'too many requests',
      'tạm thời bị hạn chế',
      'access denied',
    ],
  },
} as const;
