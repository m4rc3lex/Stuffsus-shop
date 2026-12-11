/* Stuffsus — storefront behaviour (API driven) */
(function () {
    'use strict';

    var S = window.SS;
    var $ = function (id) { return document.getElementById(id); };
    var esc = S.escapeHtml;

    if (!S.token() || !S.user()) { window.location.replace('/login.html'); return; }

    var state = {
        category: '', search: '', page: 1, pageSize: 9,
        sort: 'default', minPrice: '', maxPrice: '', totalPages: 1,
        products: {}, categories: [], wishlist: [],
        cart: { items: [], count: 0, total: 0 },
        orders: [], returns: [], addresses: [], quote: null, couponCode: '', site: null, currentOrderId: null,
        viewed: 0, detailQty: 1, activeProduct: null, reviewData: null
    };

    var LANG = {
        en: {
            home: 'Home', shop: 'Shop', blog: 'Blog', cart: 'Cart', account: 'Account',
            search: 'Search on Stuffsus', searchBtn: 'Search',
            category: 'Category', allProducts: 'All Products', bestSellers: 'Best Sellers',
            explore: 'Explore our recommendations',
            sortLabel: 'Sort by', sortDefault: 'Relevance', sortPriceAsc: 'Price: low to high',
            sortPriceDesc: 'Price: high to low', sortRating: 'Top rated', sortNewest: 'Newest',
            priceMin: 'Min. price', priceMax: 'Max. price', apply: 'Apply', clear: 'Clear',
            add: 'Add to Cart', buy: 'Buy Now', checkout: 'Checkout',
            yourCart: 'Your Cart', cartEmpty: 'Your cart is empty', total: 'Total', each: 'each',
            subtotal: 'Subtotal', discount: 'Discount', tax: 'Tax', free: 'Free',
            back: 'Back', brand: 'Brand', warranty: 'Warranty', shipping: 'Shipping',
            inStock: 'In stock', outOfStock: 'Out of stock', freeOver: 'Free over', freeShipping: 'Free shipping',
            checkoutTitle: 'Checkout', fullName: 'Full name', email: 'Email', address: 'Address',
            city: 'City', zip: 'ZIP code', payment: 'Payment method', payByCard: 'Credit / debit card',
            payPal: 'PayPal', cash: 'Cash on delivery', coupon: 'Discount coupon',
            couponPlaceholder: 'e.g. WELCOME10', couponApply: 'Apply', cancel: 'Cancel',
            placeOrder: 'Place Order', processing: 'Processing…', orderConfirmed: 'Order confirmed!',
            continueShopping: 'Continue shopping',
            myAccount: 'My Account', edit: 'Edit', save: 'Save', darkMode: 'Dark Mode', lightMode: 'Light Mode',
            sessionStats: 'Session Stats', viewed: 'Viewed', inCart: 'In Cart', cartValue: 'Cart Value',
            myOrders: 'My Orders', wishlist: 'Wishlist', preferences: 'Preferences',
            language: 'Language', currency: 'Currency', lastVisit: 'Last Visit', logout: 'Log out',
            selectLanguage: 'Select Language', selectCurrency: 'Select Currency',
            footerAbout: 'About', footerSupport: 'Support', footerSocial: 'Social Media',
            myOrdersLink: 'My Orders', shippingLink: 'Shipping', returnsLink: 'Returns', faqLink: 'FAQ',
            terms: 'Terms of Service', privacy: 'Privacy Policy', cookies: 'Cookies',
            noOrders: 'No orders yet.', noFavorites: 'No favorites yet.',
            loading: 'Loading products…', noProducts: 'No products found. Try another search or category.',
            itemAdded: 'Product added to cart', cartIsEmpty: 'Your cart is empty',
            reviewsTitle: 'Reviews', reviewsEmpty: 'No written reviews yet. Be the first to share your experience.',
            ratings: 'ratings', writeReview: 'Write a review', reviewRating: 'Your rating',
            reviewTitle: 'Title (optional)', reviewBody: 'Your review',
            reviewBodyPlaceholder: 'What did you like or dislike? (min. 10 characters)',
            reviewSubmit: 'Publish review', reviewPending: 'Thanks! Your review is awaiting moderation.',
            reviewMinePending: 'Your review is awaiting moderation.', reviewDelete: 'Delete my review',
            verifiedBuyer: 'Verified customer',
            verifyBanner: 'Your email is not verified yet. Confirm it to secure your account.',
            verifySend: 'Send link',
            verifySent: 'Verification link sent. Check your inbox.'
        },
        es: {
            home: 'Inicio', shop: 'Tienda', blog: 'Blog', cart: 'Carrito', account: 'Cuenta',
            search: 'Buscar en Stuffsus', searchBtn: 'Buscar',
            category: 'Categoría', allProducts: 'Todos los productos', bestSellers: 'Más vendidos',
            explore: 'Explora nuestras recomendaciones',
            sortLabel: 'Ordenar por', sortDefault: 'Relevancia', sortPriceAsc: 'Precio: menor a mayor',
            sortPriceDesc: 'Precio: mayor a menor', sortRating: 'Mejor valorados', sortNewest: 'Novedades',
            priceMin: 'Precio mín.', priceMax: 'Precio máx.', apply: 'Aplicar', clear: 'Limpiar',
            add: 'Añadir al Carrito', buy: 'Comprar Ahora', checkout: 'Finalizar compra',
            yourCart: 'Tu Carrito', cartEmpty: 'Tu carrito está vacío', total: 'Total', each: 'c/u',
            subtotal: 'Subtotal', discount: 'Descuento', tax: 'Impuestos', free: 'Gratis',
            back: 'Volver', brand: 'Marca', warranty: 'Garantía', shipping: 'Envío',
            inStock: 'En stock', outOfStock: 'Agotado', freeOver: 'Gratis desde', freeShipping: 'Envío gratis',
            checkoutTitle: 'Finalizar compra', fullName: 'Nombre completo', email: 'Correo electrónico',
            address: 'Dirección', city: 'Ciudad', zip: 'Código postal', payment: 'Método de pago',
            payByCard: 'Tarjeta de crédito / débito', payPal: 'PayPal', cash: 'Pago contra reembolso',
            coupon: 'Cupón de descuento', couponPlaceholder: 'Ej. WELCOME10', couponApply: 'Aplicar',
            cancel: 'Cancelar', placeOrder: 'Realizar pedido', processing: 'Procesando…',
            orderConfirmed: '¡Pedido confirmado!', continueShopping: 'Seguir comprando',
            myAccount: 'Mi Cuenta', edit: 'Editar', save: 'Guardar', darkMode: 'Modo oscuro', lightMode: 'Modo claro',
            sessionStats: 'Estadísticas de sesión', viewed: 'Vistos', inCart: 'En carrito',
            cartValue: 'Valor del carrito', myOrders: 'Mis pedidos', wishlist: 'Favoritos',
            preferences: 'Preferencias', language: 'Idioma', currency: 'Moneda',
            lastVisit: 'Última visita', logout: 'Cerrar sesión',
            selectLanguage: 'Selecciona idioma', selectCurrency: 'Selecciona moneda',
            footerAbout: 'Acerca de', footerSupport: 'Soporte', footerSocial: 'Redes sociales',
            myOrdersLink: 'Mis pedidos', shippingLink: 'Envíos', returnsLink: 'Devoluciones', faqLink: 'FAQ',
            terms: 'Términos del servicio', privacy: 'Privacidad', cookies: 'Cookies',
            noOrders: 'Aún no hay pedidos.', noFavorites: 'Aún no hay favoritos.',
            loading: 'Cargando productos…', noProducts: 'No se encontraron productos. Prueba otra búsqueda o categoría.',
            itemAdded: 'Producto añadido al carrito', cartIsEmpty: 'Tu carrito está vacío',
            reviewsTitle: 'Reseñas', reviewsEmpty: 'Aún no hay reseñas escritas. Sé el primero en compartir tu experiencia.',
            ratings: 'valoraciones', writeReview: 'Escribir una reseña', reviewRating: 'Tu valoración',
            reviewTitle: 'Título (opcional)', reviewBody: 'Tu reseña',
            reviewBodyPlaceholder: '¿Qué te gustó o qué mejorarías? (mín. 10 caracteres)',
            reviewSubmit: 'Publicar reseña', reviewPending: '¡Gracias! Tu reseña está pendiente de moderación.',
            reviewMinePending: 'Tu reseña está pendiente de moderación.', reviewDelete: 'Eliminar mi reseña',
            verifiedBuyer: 'Cliente verificado',
            verifyBanner: 'Tu email aún no está verificado. Confírmalo para proteger tu cuenta.',
            verifySend: 'Enviar enlace',
            verifySent: 'Enlace de verificación enviado. Revisa tu correo.'
        },
        fr: {
            home: 'Accueil', shop: 'Boutique', blog: 'Blog', cart: 'Panier', account: 'Compte',
            search: 'Rechercher sur Stuffsus', searchBtn: 'Rechercher',
            category: 'Catégorie', allProducts: 'Tous les produits', bestSellers: 'Meilleures ventes',
            explore: 'Découvrez nos recommandations',
            sortLabel: 'Trier par', sortDefault: 'Pertinence', sortPriceAsc: 'Prix : croissant',
            sortPriceDesc: 'Prix : décroissant', sortRating: 'Mieux notés', sortNewest: 'Nouveautés',
            priceMin: 'Prix min.', priceMax: 'Prix max.', apply: 'Appliquer', clear: 'Effacer',
            add: 'Ajouter au Panier', buy: 'Acheter', checkout: 'Commander',
            yourCart: 'Votre Panier', cartEmpty: 'Votre panier est vide', total: 'Total', each: "l'unité",
            subtotal: 'Sous-total', discount: 'Remise', tax: 'Taxes', free: 'Gratuit',
            back: 'Retour', brand: 'Marque', warranty: 'Garantie', shipping: 'Livraison',
            inStock: 'En stock', outOfStock: 'Rupture de stock', freeOver: 'Gratuit dès', freeShipping: 'Livraison offerte',
            checkoutTitle: 'Commander', fullName: 'Nom complet', email: 'E-mail', address: 'Adresse',
            city: 'Ville', zip: 'Code postal', payment: 'Paiement', payByCard: 'Carte bancaire',
            payPal: 'PayPal', cash: 'Paiement à la livraison', coupon: 'Code promo',
            couponPlaceholder: 'Ex. WELCOME10', couponApply: 'Appliquer', cancel: 'Annuler',
            placeOrder: 'Passer la commande', processing: 'Traitement…', orderConfirmed: 'Commande confirmée !',
            continueShopping: 'Continuer les achats',
            myAccount: 'Mon Compte', edit: 'Modifier', save: 'Enregistrer', darkMode: 'Mode sombre',
            lightMode: 'Mode clair', sessionStats: 'Statistiques', viewed: 'Vus', inCart: 'Au panier',
            cartValue: 'Valeur du panier', myOrders: 'Mes commandes', wishlist: 'Favoris',
            preferences: 'Préférences', language: 'Langue', currency: 'Devise',
            lastVisit: 'Dernière visite', logout: 'Déconnexion',
            selectLanguage: 'Choisir la langue', selectCurrency: 'Choisir la devise',
            footerAbout: 'À propos', footerSupport: 'Support', footerSocial: 'Réseaux sociaux',
            myOrdersLink: 'Mes commandes', shippingLink: 'Livraison', returnsLink: 'Retours', faqLink: 'FAQ',
            terms: 'Conditions générales', privacy: 'Confidentialité', cookies: 'Cookies',
            noOrders: 'Aucune commande pour le moment.', noFavorites: 'Aucun favori pour le moment.',
            loading: 'Chargement des produits…', noProducts: 'Aucun produit trouvé. Essayez une autre recherche.',
            itemAdded: 'Produit ajouté au panier', cartIsEmpty: 'Votre panier est vide',
            reviewsTitle: 'Avis', reviewsEmpty: "Pas encore d'avis écrit. Soyez le premier à partager votre expérience.",
            ratings: 'notes', writeReview: 'Écrire un avis', reviewRating: 'Votre note',
            reviewTitle: 'Titre (facultatif)', reviewBody: 'Votre avis',
            reviewBodyPlaceholder: "Qu'avez-vous aimé ou non ? (min. 10 caractères)",
            reviewSubmit: "Publier l'avis", reviewPending: 'Merci ! Votre avis est en attente de modération.',
            reviewMinePending: 'Votre avis est en attente de modération.', reviewDelete: 'Supprimer mon avis',
            verifiedBuyer: 'Client vérifié'
        },
        de: {
            home: 'Start', shop: 'Shop', blog: 'Blog', cart: 'Warenkorb', account: 'Konto',
            search: 'Auf Stuffsus suchen', searchBtn: 'Suchen',
            category: 'Kategorie', allProducts: 'Alle Produkte', bestSellers: 'Bestseller',
            explore: 'Unsere Empfehlungen',
            sortLabel: 'Sortieren nach', sortDefault: 'Relevanz', sortPriceAsc: 'Preis: aufsteigend',
            sortPriceDesc: 'Preis: absteigend', sortRating: 'Bestbewertet', sortNewest: 'Neuheiten',
            priceMin: 'Min. Preis', priceMax: 'Max. Preis', apply: 'Anwenden', clear: 'Zurücksetzen',
            add: 'In den Warenkorb', buy: 'Jetzt kaufen', checkout: 'Kasse',
            yourCart: 'Dein Warenkorb', cartEmpty: 'Dein Warenkorb ist leer', total: 'Gesamt', each: 'pro Stück',
            subtotal: 'Zwischensumme', discount: 'Rabatt', tax: 'Steuern', free: 'Kostenlos',
            back: 'Zurück', brand: 'Marke', warranty: 'Garantie', shipping: 'Versand',
            inStock: 'Auf Lager', outOfStock: 'Ausverkauft', freeOver: 'Gratis ab', freeShipping: 'Kostenloser Versand',
            checkoutTitle: 'Kasse', fullName: 'Vollständiger Name', email: 'E-Mail', address: 'Adresse',
            city: 'Stadt', zip: 'Postleitzahl', payment: 'Zahlungsart', payByCard: 'Karte',
            payPal: 'PayPal', cash: 'Nachnahme', coupon: 'Rabattcode',
            couponPlaceholder: 'z. B. WELCOME10', couponApply: 'Anwenden', cancel: 'Abbrechen',
            placeOrder: 'Bestellen', processing: 'Verarbeitung…', orderConfirmed: 'Bestellung bestätigt!',
            continueShopping: 'Weiter einkaufen',
            myAccount: 'Mein Konto', edit: 'Bearbeiten', save: 'Speichern', darkMode: 'Dunkelmodus',
            lightMode: 'Hellmodus', sessionStats: 'Sitzungsstatistik', viewed: 'Angesehen', inCart: 'Im Warenkorb',
            cartValue: 'Warenkorbwert', myOrders: 'Meine Bestellungen', wishlist: 'Wunschliste',
            preferences: 'Einstellungen', language: 'Sprache', currency: 'Währung',
            lastVisit: 'Letzter Besuch', logout: 'Abmelden',
            selectLanguage: 'Sprache wählen', selectCurrency: 'Währung wählen',
            footerAbout: 'Über uns', footerSupport: 'Support', footerSocial: 'Soziale Medien',
            myOrdersLink: 'Meine Bestellungen', shippingLink: 'Versand', returnsLink: 'Rückgaben', faqLink: 'FAQ',
            terms: 'AGB', privacy: 'Datenschutz', cookies: 'Cookies',
            noOrders: 'Noch keine Bestellungen.', noFavorites: 'Noch keine Favoriten.',
            loading: 'Produkte werden geladen…', noProducts: 'Keine Produkte gefunden. Versuche eine andere Suche.',
            itemAdded: 'Produkt zum Warenkorb hinzugefügt', cartIsEmpty: 'Dein Warenkorb ist leer',
            reviewsTitle: 'Bewertungen', reviewsEmpty: 'Noch keine geschriebenen Bewertungen. Teile als Erster deine Erfahrung.',
            ratings: 'Bewertungen', writeReview: 'Bewertung schreiben', reviewRating: 'Deine Bewertung',
            reviewTitle: 'Titel (optional)', reviewBody: 'Deine Bewertung',
            reviewBodyPlaceholder: 'Was hat dir gefallen oder nicht? (mind. 10 Zeichen)',
            reviewSubmit: 'Bewertung veröffentlichen', reviewPending: 'Danke! Deine Bewertung wartet auf Freigabe.',
            reviewMinePending: 'Deine Bewertung wartet auf Freigabe.', reviewDelete: 'Meine Bewertung löschen',
            verifiedBuyer: 'Verifizierter Kunde'
        },
        pt: {
            home: 'Início', shop: 'Loja', blog: 'Blog', cart: 'Carrinho', account: 'Conta',
            search: 'Pesquisar no Stuffsus', searchBtn: 'Pesquisar',
            category: 'Categoria', allProducts: 'Todos os produtos', bestSellers: 'Mais vendidos',
            explore: 'Explore nossas recomendações',
            sortLabel: 'Ordenar por', sortDefault: 'Relevância', sortPriceAsc: 'Preço: menor para maior',
            sortPriceDesc: 'Preço: maior para menor', sortRating: 'Melhor avaliados', sortNewest: 'Novidades',
            priceMin: 'Preço mín.', priceMax: 'Preço máx.', apply: 'Aplicar', clear: 'Limpar',
            add: 'Adicionar ao Carrinho', buy: 'Comprar Agora', checkout: 'Finalizar compra',
            yourCart: 'Seu Carrinho', cartEmpty: 'Seu carrinho está vazio', total: 'Total', each: 'cada',
            subtotal: 'Subtotal', discount: 'Desconto', tax: 'Impostos', free: 'Grátis',
            back: 'Voltar', brand: 'Marca', warranty: 'Garantia', shipping: 'Envio',
            inStock: 'Em estoque', outOfStock: 'Esgotado', freeOver: 'Grátis acima de', freeShipping: 'Envio grátis',
            checkoutTitle: 'Finalizar compra', fullName: 'Nome completo', email: 'E-mail', address: 'Endereço',
            city: 'Cidade', zip: 'CEP', payment: 'Forma de pagamento', payByCard: 'Cartão',
            payPal: 'PayPal', cash: 'Pagamento na entrega', coupon: 'Cupom de desconto',
            couponPlaceholder: 'Ex. WELCOME10', couponApply: 'Aplicar', cancel: 'Cancelar',
            placeOrder: 'Fazer pedido', processing: 'Processando…', orderConfirmed: 'Pedido confirmado!',
            continueShopping: 'Continuar comprando',
            myAccount: 'Minha Conta', edit: 'Editar', save: 'Salvar', darkMode: 'Modo escuro',
            lightMode: 'Modo claro', sessionStats: 'Estatísticas da sessão', viewed: 'Vistos', inCart: 'No carrinho',
            cartValue: 'Valor do carrinho', myOrders: 'Meus pedidos', wishlist: 'Favoritos',
            preferences: 'Preferências', language: 'Idioma', currency: 'Moeda',
            lastVisit: 'Última visita', logout: 'Sair',
            selectLanguage: 'Selecione o idioma', selectCurrency: 'Selecione a moeda',
            footerAbout: 'Sobre', footerSupport: 'Suporte', footerSocial: 'Redes sociais',
            myOrdersLink: 'Meus pedidos', shippingLink: 'Envio', returnsLink: 'Devoluções', faqLink: 'FAQ',
            terms: 'Termos de serviço', privacy: 'Privacidade', cookies: 'Cookies',
            noOrders: 'Nenhum pedido ainda.', noFavorites: 'Nenhum favorito ainda.',
            loading: 'Carregando produtos…', noProducts: 'Nenhum produto encontrado. Tente outra busca.',
            itemAdded: 'Produto adicionado ao carrinho', cartIsEmpty: 'Seu carrinho está vazio',
            reviewsTitle: 'Avaliações', reviewsEmpty: 'Ainda não há avaliações escritas. Seja o primeiro a compartilhar sua experiência.',
            ratings: 'avaliações', writeReview: 'Escrever avaliação', reviewRating: 'Sua nota',
            reviewTitle: 'Título (opcional)', reviewBody: 'Sua avaliação',
            reviewBodyPlaceholder: 'O que você gostou ou não? (mín. 10 caracteres)',
            reviewSubmit: 'Publicar avaliação', reviewPending: 'Obrigado! Sua avaliação aguarda moderação.',
            reviewMinePending: 'Sua avaliação aguarda moderação.', reviewDelete: 'Excluir minha avaliação',
            verifiedBuyer: 'Cliente verificado'
        },
        ja: {
            home: 'ホーム', shop: 'ショップ', blog: 'ブログ', cart: 'カート', account: 'アカウント',
            search: 'Stuffsusで検索', searchBtn: '検索',
            category: 'カテゴリー', allProducts: 'すべての商品', bestSellers: 'ベストセラー',
            explore: 'おすすめ商品',
            sortLabel: '並び替え', sortDefault: 'おすすめ順', sortPriceAsc: '価格: 安い順',
            sortPriceDesc: '価格: 高い順', sortRating: '評価順', sortNewest: '新着順',
            priceMin: '最低価格', priceMax: '最高価格', apply: '適用', clear: 'クリア',
            add: 'カートに追加', buy: '今すぐ買う', checkout: '購入する',
            yourCart: 'カート', cartEmpty: 'カートは空です', total: '合計', each: '各',
            subtotal: '小計', discount: '割引', tax: '税', free: '無料',
            back: '戻る', brand: 'ブランド', warranty: '保証', shipping: '配送',
            inStock: '在庫あり', outOfStock: '在庫切れ', freeOver: '無料配送', freeShipping: '送料無料',
            checkoutTitle: '購入手続き', fullName: '氏名', email: 'メール', address: '住所',
            city: '市区町村', zip: '郵便番号', payment: '支払い方法', payByCard: 'クレジットカード',
            payPal: 'PayPal', cash: '代金引換', coupon: 'クーポン',
            couponPlaceholder: '例: WELCOME10', couponApply: '適用', cancel: 'キャンセル',
            placeOrder: '注文する', processing: '処理中…', orderConfirmed: 'ご注文が確定しました！',
            continueShopping: '買い物を続ける',
            myAccount: 'マイアカウント', edit: '編集', save: '保存', darkMode: 'ダークモード',
            lightMode: 'ライトモード', sessionStats: 'セッション統計', viewed: '閲覧', inCart: 'カート内',
            cartValue: 'カート金額', myOrders: '注文履歴', wishlist: 'お気に入り',
            preferences: '設定', language: '言語', currency: '通貨',
            lastVisit: '前回の訪問', logout: 'ログアウト',
            selectLanguage: '言語を選択', selectCurrency: '通貨を選択',
            footerAbout: '会社情報', footerSupport: 'サポート', footerSocial: 'SNS',
            myOrdersLink: '注文履歴', shippingLink: '配送', returnsLink: '返品', faqLink: 'FAQ',
            terms: '利用規約', privacy: 'プライバシー', cookies: 'クッキー',
            noOrders: '注文はまだありません。', noFavorites: 'お気に入りはまだありません。',
            loading: '商品を読み込み中…', noProducts: '商品が見つかりません。別の検索をお試しください。',
            itemAdded: 'カートに追加しました', cartIsEmpty: 'カートは空です',
            reviewsTitle: 'レビュー', reviewsEmpty: 'まだレビューはありません。最初の体験を共有しましょう。',
            ratings: '件の評価', writeReview: 'レビューを書く', reviewRating: '評価',
            reviewTitle: 'タイトル（任意）', reviewBody: 'レビュー',
            reviewBodyPlaceholder: '良かった点や改善点をお聞かせください（10文字以上）',
            reviewSubmit: 'レビューを投稿', reviewPending: 'ありがとうございます！レビューは承認待ちです。',
            reviewMinePending: 'あなたのレビューは承認待ちです。', reviewDelete: '自分のレビューを削除',
            verifiedBuyer: '購入済み顧客'
        }
    };
    var LANG_NAMES = { en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ja: '日本語' };
    var EXTRA_LANG = {
        en: {
            relatedTitle: 'You may also like', recentlyViewed: 'Recently viewed',
            tracking: 'Tracking', carrier: 'Carrier', cancelOrder: 'Cancel order',
            cancelConfirm: 'Cancel this order?', orderCancelled: 'Order cancelled',
            phone: 'Phone', country: 'Country',
            orderNote: 'Order note (optional)', orderNotePlaceholder: 'Delivery instructions, gift message…',
            savedAddress: 'Saved address', saveAddress: 'Save this address to my account',
            addresses: 'Saved addresses', noAddresses: 'No saved addresses yet.', addAddress: '+ Add address',
            addressLabel: 'Label', recipient: 'Recipient', addressSaved: 'Address saved',
            addressDeleted: 'Address removed', defaultAddress: 'Default', makeDefault: 'Make default',
            deleteAddress: 'Delete', notifyTitle: "Notify me when it's back",
            notifyButton: 'Notify me', notifyDone: "We'll email you when it is available again.",
            privacy: 'Privacy', exportData: 'Export my data', deleteAccount: 'Delete my account',
            deleteAccountConfirm: 'Delete your account? This cannot be undone. Enter your password to confirm.',
            accountDeleted: 'Your account has been deleted.', orderTimeline: 'Order timeline',
            customerNote: 'Note', deliveredTo: 'Delivery details',
            security: 'Security', currentPassword: 'Current password', newPassword: 'New password',
            confirmPassword: 'Confirm password', updatePassword: 'Update password',
            passwordUpdated: 'Password updated. Other sessions were signed out.',
            passwordMismatch: 'The new passwords do not match.', profileUpdated: 'Profile updated',
            reorder: 'Buy again', reorderDone: 'Items added to your cart', reorderSkipped: 'some items are unavailable',
            invoice: 'Invoice', myReturns: 'Returns', noReturns: 'No return requests yet.',
            requestReturn: 'Request a return', returnReason: 'Reason for return',
            returnReasonPlaceholder: 'Tell us why you want to return these items…',
            returnSubmit: 'Submit return request', returnDone: 'Return requested. We will review it and email you.',
            returnCancel: 'Cancel return', returnCancelled: 'Return cancelled',
            returnWindow: 'You can request a return within 30 days of delivery.',
            returnItems: 'Select the items to return', returnRefund: 'Estimated refund',
            trackOrderLink: 'Track order'
        },
        es: {
            relatedTitle: 'También te puede gustar', recentlyViewed: 'Vistos recientemente',
            tracking: 'Seguimiento', carrier: 'Transportista', cancelOrder: 'Cancelar pedido',
            cancelConfirm: '¿Cancelar este pedido?', orderCancelled: 'Pedido cancelado',
            phone: 'Teléfono', country: 'País',
            orderNote: 'Nota del pedido (opcional)', orderNotePlaceholder: 'Instrucciones de entrega, dedicatoria…',
            savedAddress: 'Dirección guardada', saveAddress: 'Guardar esta dirección en mi cuenta',
            addresses: 'Direcciones guardadas', noAddresses: 'Aún no hay direcciones guardadas.',
            addAddress: '+ Añadir dirección', addressLabel: 'Etiqueta', recipient: 'Destinatario',
            addressSaved: 'Dirección guardada', addressDeleted: 'Dirección eliminada',
            defaultAddress: 'Predeterminada', makeDefault: 'Predeterminada', deleteAddress: 'Eliminar',
            notifyTitle: 'Avísame cuando vuelva', notifyButton: 'Avísame',
            notifyDone: 'Te avisaremos por email cuando vuelva a estar disponible.',
            privacy: 'Privacidad', exportData: 'Exportar mis datos', deleteAccount: 'Eliminar mi cuenta',
            deleteAccountConfirm: '¿Eliminar tu cuenta? No se puede deshacer. Escribe tu contraseña para confirmar.',
            accountDeleted: 'Tu cuenta se ha eliminado.', orderTimeline: 'Historial del pedido',
            customerNote: 'Nota', deliveredTo: 'Datos de entrega',
            security: 'Seguridad', currentPassword: 'Contraseña actual', newPassword: 'Nueva contraseña',
            confirmPassword: 'Confirmar contraseña', updatePassword: 'Actualizar contraseña',
            passwordUpdated: 'Contraseña actualizada. Las demás sesiones se han cerrado.',
            passwordMismatch: 'Las contraseñas nuevas no coinciden.', profileUpdated: 'Perfil actualizado',
            reorder: 'Volver a comprar', reorderDone: 'Productos añadidos al carrito',
            reorderSkipped: 'algunos productos no están disponibles', invoice: 'Factura',
            myReturns: 'Devoluciones', noReturns: 'Aún no hay devoluciones.',
            requestReturn: 'Solicitar devolución', returnReason: 'Motivo de la devolución',
            returnReasonPlaceholder: 'Cuéntanos por qué quieres devolver estos productos…',
            returnSubmit: 'Enviar solicitud', returnDone: 'Devolución solicitada. La revisaremos y te escribiremos.',
            returnCancel: 'Cancelar devolución', returnCancelled: 'Devolución cancelada',
            returnWindow: 'Puedes solicitar una devolución en los 30 días siguientes a la entrega.',
            returnItems: 'Selecciona los productos a devolver', returnRefund: 'Reembolso estimado',
            trackOrderLink: 'Seguir pedido'
        },
        fr: {
            relatedTitle: 'Vous aimerez aussi', recentlyViewed: 'Vus récemment',
            tracking: 'Suivi', carrier: 'Transporteur', cancelOrder: 'Annuler la commande',
            cancelConfirm: 'Annuler cette commande ?', orderCancelled: 'Commande annulée',
            myReturns: 'Retours', noReturns: 'Aucune demande de retour.',
            requestReturn: 'Demander un retour', returnReason: 'Motif du retour',
            returnReasonPlaceholder: 'Dites-nous pourquoi vous souhaitez retourner ces articles…',
            returnSubmit: 'Envoyer la demande',
            returnDone: 'Retour demandé. Nous allons l’examiner et vous écrire.',
            returnCancel: 'Annuler le retour', returnCancelled: 'Retour annulé',
            returnWindow: 'Vous pouvez demander un retour dans les 30 jours suivant la livraison.',
            returnItems: 'Sélectionnez les articles à retourner',
            returnRefund: 'Remboursement estimé', trackOrderLink: 'Suivre la commande'
        },
        de: {
            relatedTitle: 'Das könnte dir auch gefallen', recentlyViewed: 'Zuletzt angesehen',
            tracking: 'Sendungsverfolgung', carrier: 'Versanddienst', cancelOrder: 'Bestellung stornieren',
            cancelConfirm: 'Diese Bestellung stornieren?', orderCancelled: 'Bestellung storniert',
            myReturns: 'Rücksendungen', noReturns: 'Noch keine Rücksendungen.',
            requestReturn: 'Rücksendung anfordern', returnReason: 'Grund der Rücksendung',
            returnReasonPlaceholder: 'Sagen Sie uns, warum Sie diese Artikel zurückgeben möchten…',
            returnSubmit: 'Anfrage senden',
            returnDone: 'Rücksendung angefordert. Wir prüfen sie und melden uns per E-Mail.',
            returnCancel: 'Rücksendung stornieren', returnCancelled: 'Rücksendung storniert',
            returnWindow: 'Sie können innerhalb von 30 Tagen nach Lieferung eine Rücksendung anfordern.',
            returnItems: 'Artikel für die Rücksendung auswählen',
            returnRefund: 'Geschätzte Erstattung', trackOrderLink: 'Bestellung verfolgen'
        },
        pt: {
            relatedTitle: 'Também podes gostar', recentlyViewed: 'Vistos recentemente',
            tracking: 'Rastreamento', carrier: 'Transportadora', cancelOrder: 'Cancelar pedido',
            cancelConfirm: 'Cancelar este pedido?', orderCancelled: 'Pedido cancelado',
            myReturns: 'Devoluções', noReturns: 'Ainda não há devoluções.',
            requestReturn: 'Solicitar devolução', returnReason: 'Motivo da devolução',
            returnReasonPlaceholder: 'Diga-nos por que quer devolver estes artigos…',
            returnSubmit: 'Enviar pedido',
            returnDone: 'Devolução solicitada. Vamos analisá-la e escrever-lhe.',
            returnCancel: 'Cancelar devolução', returnCancelled: 'Devolução cancelada',
            returnWindow: 'Pode solicitar uma devolução nos 30 dias seguintes à entrega.',
            returnItems: 'Selecione os artigos a devolver',
            returnRefund: 'Reembolso estimado', trackOrderLink: 'Acompanhar encomenda'
        },
        ja: {
            relatedTitle: 'こちらもおすすめ', recentlyViewed: '最近見た商品',
            tracking: '追跡', carrier: '配送業者', cancelOrder: '注文をキャンセル',
            cancelConfirm: 'この注文をキャンセルしますか？', orderCancelled: '注文をキャンセルしました',
            myReturns: '返品', noReturns: '返品リクエストはまだありません。',
            requestReturn: '返品を申請', returnReason: '返品理由',
            returnReasonPlaceholder: '返品理由をご記入ください…',
            returnSubmit: 'リクエストを送信',
            returnDone: '返品を申請しました。確認の上、メールでご連絡します。',
            returnCancel: '返品をキャンセル', returnCancelled: '返品をキャンセルしました',
            returnWindow: '配達後30日以内に返品を申請できます。',
            returnItems: '返品する商品を選択',
            returnRefund: '返金見込み額', trackOrderLink: '注文を追跡'
        }
    };
    Object.keys(EXTRA_LANG).forEach(function (code) {
        Object.assign(LANG[code], EXTRA_LANG[code]);
    });
    var RECENT_KEY = 'stuffsus_recent';
    var STATUS_LABELS = {
        en: { Pending: 'Pending', Paid: 'Paid', Shipped: 'Shipped', Delivered: 'Delivered', Cancelled: 'Cancelled' },
        es: { Pending: 'Pendiente', Paid: 'Pagado', Shipped: 'Enviado', Delivered: 'Entregado', Cancelled: 'Cancelado' },
        fr: { Pending: 'En attente', Paid: 'Payée', Shipped: 'Expédiée', Delivered: 'Livrée', Cancelled: 'Annulée' },
        de: { Pending: 'Ausstehend', Paid: 'Bezahlt', Shipped: 'Versandt', Delivered: 'Geliefert', Cancelled: 'Storniert' },
        pt: { Pending: 'Pendente', Paid: 'Pago', Shipped: 'Enviado', Delivered: 'Entregue', Cancelled: 'Cancelado' },
        ja: { Pending: '保留中', Paid: '支払済み', Shipped: '発送済み', Delivered: '配達済み', Cancelled: 'キャンセル' }
    };
    var RETURN_LABELS = {
        en: { Requested: 'Requested', Approved: 'Approved', Rejected: 'Rejected', Refunded: 'Refunded', Cancelled: 'Cancelled' },
        es: { Requested: 'Solicitada', Approved: 'Aprobada', Rejected: 'Rechazada', Refunded: 'Reembolsada', Cancelled: 'Cancelada' },
        fr: { Requested: 'Demandée', Approved: 'Approuvée', Rejected: 'Refusée', Refunded: 'Remboursée', Cancelled: 'Annulée' },
        de: { Requested: 'Angefragt', Approved: 'Genehmigt', Rejected: 'Abgelehnt', Refunded: 'Erstattet', Cancelled: 'Storniert' },
        pt: { Requested: 'Solicitada', Approved: 'Aprovada', Rejected: 'Rejeitada', Refunded: 'Reembolsada', Cancelled: 'Cancelada' },
        ja: { Requested: '申請中', Approved: '承認済み', Rejected: '却下', Refunded: '返金済み', Cancelled: 'キャンセル' }
    };

    function t(key) {
        var dict = LANG[S.lang()] || LANG.en;
        return dict[key] || LANG.en[key] || key;
    }
    function statusLabel(status) {
        var dict = STATUS_LABELS[S.lang()] || STATUS_LABELS.en;
        return dict[status] || status;
    }
    function returnStatusLabel(status) {
        var dict = RETURN_LABELS[S.lang()] || RETURN_LABELS.en;
        return dict[status] || status;
    }
    var SUN = '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
    var MOON = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';

    // ── Boot ────────────────────────────────────────────────────────────────
    S.applyTheme(S.theme() === 'dark');
    applyLang();
    updateThemeUI();

    // Restore filters from the URL so pages are shareable
    var urlParams = new URLSearchParams(window.location.search);
    state.category = urlParams.get('category') || '';
    state.search = urlParams.get('search') || '';
    state.sort = urlParams.get('sort') || 'default';
    state.minPrice = urlParams.get('min') || '';
    state.maxPrice = urlParams.get('max') || '';
    state.page = Math.max(1, parseInt(urlParams.get('page'), 10) || 1);
    $('sort-select').value = state.sort;
    $('price-min').value = state.minPrice;
    $('price-max').value = state.maxPrice;

    setUserDisplay(S.user());
    var last = localStorage.getItem(S.KEYS.visit);
    if ($('last-visit')) $('last-visit').textContent = last ? 'Last visit: ' + last : 'First time here!';
    var today = new Date().toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
    localStorage.setItem(S.KEYS.visit, today);

    (async function boot() {
        try {
            var me = await S.api('/api/auth/me');
            S.setSession({ token: S.token(), user: me });
            setUserDisplay(me);
            try { await S.api('/api/cart/merge', { method: 'POST' }); } catch (e) { /* non-blocking */ }
        } catch (e) {
            if (e.status === 401) { S.clearSession(); window.location.replace('/login.html'); return; }
        }
        loadSite();
        loadCategories();
        await loadProducts();
        loadFeatured();
        await loadCart();
        loadOrders();
        loadWishlist();
        renderRecent();
        if (urlParams.get('product')) await openBySlug(urlParams.get('product'));
    })();

    async function openBySlug(slug) {
        try {
            var p = await S.api('/api/products/slug/' + encodeURIComponent(slug));
            state.products[p.id] = p;
            openDetail(p);
        } catch (e) {
            S.toast('Product not found', 'error');
        }
    }

    // ── Catalog ─────────────────────────────────────────────────────────────
    async function loadProducts() {
        var host = $('shop-products');
        host.innerHTML = '<p class="ss-muted">' + t('loading') + '</p>';
        var params = new URLSearchParams({
            page: state.page, pageSize: state.pageSize, sort: state.sort
        });
        if (state.category) params.set('category', state.category);
        if (state.search) params.set('search', state.search);
        if (state.minPrice !== '') params.set('minPrice', state.minPrice);
        if (state.maxPrice !== '') params.set('maxPrice', state.maxPrice);
        var url = new URLSearchParams();
        if (state.category) url.set('category', state.category);
        if (state.search) url.set('search', state.search);
        if (state.sort !== 'default') url.set('sort', state.sort);
        if (state.minPrice !== '') url.set('min', state.minPrice);
        if (state.maxPrice !== '') url.set('max', state.maxPrice);
        if (state.page > 1) url.set('page', state.page);
        history.replaceState(null, '', window.location.pathname + (url.toString() ? '?' + url.toString() : ''));
        updateCanonical();
        renderFilterChips();
        try {
            var data = await S.api('/api/products?' + params.toString());
            state.totalPages = data.totalPages;
            data.items.forEach(function (p) { state.products[p.id] = p; });
            if (!data.items.length) {
                host.innerHTML = '<p class="ss-muted">' + t('noProducts') + '</p>';
            } else {
                host.innerHTML = '<div data-page="' + state.page + '" class="pager__page--visible">' +
                    data.items.map(cardHtml).join('') + '</div>';
            }
            renderPager();
            applyLang();
        } catch (e) {
            host.innerHTML = '<p class="ss-muted">' + esc(e.message) + '</p>';
        }
    }

    function renderFilterChips() {
        var chips = [];
        if (state.search) chips.push(['search', 'Búsqueda: ' + state.search]);
        if (state.category) chips.push(['category', state.category]);
        if (state.minPrice !== '') chips.push(['min', 'Desde $' + state.minPrice]);
        if (state.maxPrice !== '') chips.push(['max', 'Hasta $' + state.maxPrice]);
        if (state.sort !== 'default') chips.push(['sort', 'Orden: ' + $('sort-select').selectedOptions[0].text]);
        $('filter-chips').innerHTML = chips.map(function (c) {
            return '<span class="ss-chip">' + esc(c[1]) + '<button data-chip="' + c[0] + '" aria-label="Quitar filtro">×</button></span>';
        }).join('');
    }

    function cardHtml(p) {
        var wished = state.wishlist.indexOf(p.id) !== -1;
        return '<div class="shop__card" data-id="' + p.id + '" data-slug="' + esc(p.slug || '') +
            '" data-name="' + esc(p.name) +
            '" data-price="' + p.price + '" data-rating="' + p.rating + '" data-reviews="' + p.reviewCount +
            '" data-category="' + esc(p.category) + '" data-image="' + esc(p.image) + '">' +
            '<div class="card__image-wrap"><span class="card__badge">' + esc(p.category) + '</span>' +
            '<button class="card__wish' + (wished ? ' card__wish--active' : '') + '" data-wish-id="' + p.id +
            '" aria-label="Añadir a favoritos">' + (wished ? '♥' : '♡') + '</button>' +
            '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" class="card__image" loading="lazy"></div>' +
            '<div class="card__info"><h3 class="card__title">' + esc(p.name) + '</h3>' +
            '<div class="card__meta"><div class="card__rating"><img src="/img/star.svg" alt="" class="card__star-icon">' +
            p.rating.toFixed(1) + ' <span class="card__rating-count">(' + S.reviewsLabel(p.reviewCount) + ')</span></div>' +
            '<span class="card__price" data-usd="' + p.price + '">' + S.formatPrice(p.price) + '</span></div>' +
            '<div class="card__actions"><div class="card__qty">' +
            '<button class="card__qty-btn card__qty-btn--minus" data-cid="' + p.id + '" aria-label="Decrease">−</button>' +
            '<span class="card__qty-num" data-cid="' + p.id + '">1</span>' +
            '<button class="card__qty-btn card__qty-btn--plus" data-cid="' + p.id + '" aria-label="Increase">+</button></div>' +
            '<button class="btn btn--secondary card__add-btn" data-cid="' + p.id + '">' + LANG[S.lang()].add + '</button>' +
            '<button class="btn btn--primary card__buy-btn" data-cid="' + p.id + '">' + LANG[S.lang()].buy + '</button>' +
            '</div></div></div>';
    }

    function renderPager() {
        var html = '<a href="#" class="pager__arrow" id="btn-prev"><img src="/img/back.svg" alt="Previous" class="pager__arrow-icon"></a>';
        for (var i = 1; i <= state.totalPages; i++) {
            html += '<a href="#" class="pager__number' + (i === state.page ? ' active' : '') + '" data-p="' + i + '">' + i + '</a>';
        }
        html += '<a href="#" class="pager__arrow" id="btn-next"><img src="/img/back.svg" alt="Next" class="pager__arrow-icon pager__arrow--right"></a>';
        $('pager-numbers').innerHTML = html;
    }

    $('pager-numbers').addEventListener('click', function (e) {
        var num = e.target.closest('.pager__number');
        var prev = e.target.closest('#btn-prev');
        var next = e.target.closest('#btn-next');
        e.preventDefault();
        if (num) goToPage(parseInt(num.dataset.p, 10));
        else if (prev) goToPage(state.page - 1);
        else if (next) goToPage(state.page + 1);
    });

    function goToPage(page) {
        if (page < 1 || page > state.totalPages || page === state.page) return;
        state.page = page;
        loadProducts();
        var shop = document.querySelector('[data-section="shop"]');
        if (shop) shop.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    async function loadCategories() {
        try {
            var cats = await S.api('/api/categories');
            state.categories = cats;
            $('category-list').innerHTML =
                '<li class="shop__category-item' + (state.category ? '' : ' shop__category-item--active') + '">' +
                '<img src="/img/bag.svg" class="shop__item-icon" alt=""><a href="#" data-category="" data-i18n="allProducts">All products</a></li>' +
                cats.map(function (c) {
                    var thumb = c.image || c.icon;
                    return '<li class="shop__category-item"><img src="' + esc(thumb) + '" class="shop__item-icon shop__item-icon--image" alt="">' +
                        '<a href="#" data-category="' + esc(c.name) + '">' + esc(c.name) + ' <span class="ss-cat-count">' + c.productCount + '</span></a></li>';
                }).join('');
        } catch (e) { /* keep default menu */ }
    }

    $('category-list').addEventListener('click', function (e) {
        var link = e.target.closest('[data-category]');
        if (!link) return;
        e.preventDefault();
        state.category = link.dataset.category;
        state.page = 1;
        document.querySelectorAll('#category-list .shop__category-item').forEach(function (li) {
            li.classList.toggle('shop__category-item--active', li.querySelector('[data-category]').dataset.category === state.category);
        });
        loadProducts();
    });

    async function loadFeatured() {
        try {
            var items = await S.api('/api/products/featured?limit=6');
            items.forEach(function (p) { state.products[p.id] = p; });
            $('best-list').innerHTML = items.map(function (p) {
                return '<li class="shop__category-item"><img src="/img/gem.svg" class="shop__item-icon" alt="">' +
                    '<a href="#" data-product="' + p.id + '">' + esc(p.name) + '</a></li>';
            }).join('');
            $('explore-products').innerHTML = items.map(cardHtml).join('');
        } catch (e) {
            $('explore-products').innerHTML = '<p class="ss-muted">Recommendations unavailable.</p>';
        }
    }

    $('best-list').addEventListener('click', function (e) {
        var link = e.target.closest('[data-product]');
        if (!link) return;
        e.preventDefault();
        var p = state.products[link.dataset.product];
        if (p) openDetail(p);
    });

    async function loadSite() {
        try {
            var s = await S.api('/api/site');
            state.site = s;
            if (s.rates) S.setRates(s.rates);
            $('brand-logo').textContent = s.brand;
            $('sidebar-logo').textContent = s.brand;
            $('header-word').textContent = s.headerWord;
            $('site-tagline').textContent = s.tagline;
            document.title = s.brand + ' — ' + s.tagline;
            $('cta-heading').innerHTML = esc(s.ctaHeading).replace(/\n/g, '<br>');
            $('cta-title').textContent = s.ctaTitle;
            $('cta-text').textContent = s.ctaText;
            $('cta-support').textContent = s.supportText;
            $('footer-copyright').textContent = s.footerCopyright;
            $('footer-email').textContent = s.contactEmail;
            $('footer-email').href = 'mailto:' + s.contactEmail;
            refreshPrices();
        } catch (e) { /* defaults stay visible */ }
    }

    // ── Search ──────────────────────────────────────────────────────────────
    $('nav-search-btn').addEventListener('click', function (e) { e.preventDefault(); $('main-search').focus(); });
    var suggestTimer = null;
    function hideSuggestions() {
        var box = $('search-suggest');
        if (box) { box.hidden = true; box.innerHTML = ''; }
    }
    $('main-search').addEventListener('input', function () {
        var term = this.value.trim();
        clearTimeout(suggestTimer);
        if (term.length < 2) { hideSuggestions(); return; }
        suggestTimer = setTimeout(async function () {
            try {
                var items = await S.api('/api/products/suggest?q=' + encodeURIComponent(term) + '&limit=6');
                var box = $('search-suggest');
                if (!items.length) { hideSuggestions(); return; }
                box.innerHTML = items.map(function (p) {
                    return '<button type="button" class="search-suggest__item" data-suggest-id="' + p.id + '">' +
                        '<img src="' + esc(p.image) + '" alt=""><span><strong>' + esc(p.name) + '</strong>' +
                        '<small>' + esc(p.category) + ' · ' + S.formatPrice(p.price) + '</small></span></button>';
                }).join('');
                box.hidden = false;
            } catch (e) { hideSuggestions(); }
        }, 180);
    });
    $('search-suggest').addEventListener('click', async function (e) {
        var item = e.target.closest('[data-suggest-id]');
        if (!item) return;
        hideSuggestions();
        var id = Number(item.dataset.suggestId);
        var product = state.products[id];
        if (!product) {
            try { product = await S.api('/api/products/' + id); }
            catch (err) { S.toast(err.message, 'error'); return; }
        }
        openDetail(product);
    });
    document.addEventListener('click', function (e) {
        if (!e.target.closest('.header__search-bar')) hideSuggestions();
    });
    $('main-search').addEventListener('keydown', function (e) {
        if (e.key === 'Escape') hideSuggestions();
    });
    $('search-form').addEventListener('submit', function (e) {
        hideSuggestions();
        e.preventDefault();
        state.search = $('main-search').value.trim();
        state.page = 1;
        loadProducts();
        document.querySelector('[data-section="shop"]').scrollIntoView({ behavior: 'smooth' });
    });

    // ── Filters / chips ────────────────────────────────────────────────────
    function applyFilters() {
        state.sort = $('sort-select').value;
        state.minPrice = $('price-min').value.trim();
        state.maxPrice = $('price-max').value.trim();
        state.page = 1;
        loadProducts();
    }
    $('filter-apply').addEventListener('click', applyFilters);
    $('sort-select').addEventListener('change', applyFilters);
    $('filter-reset').addEventListener('click', function () {
        state.category = ''; state.search = ''; state.sort = 'default';
        state.minPrice = ''; state.maxPrice = ''; state.page = 1;
        $('main-search').value = ''; $('sort-select').value = 'default';
        $('price-min').value = ''; $('price-max').value = '';
        document.querySelectorAll('#category-list [data-category]').forEach(function (a) {
            a.parentElement.classList.toggle('shop__category-item--active', a.dataset.category === '');
        });
        loadProducts();
    });
    document.addEventListener('click', function (e) {
        var chip = e.target.closest('[data-chip]');
        if (chip) {
            var key = chip.dataset.chip;
            if (key === 'search') { state.search = ''; $('main-search').value = ''; }
            if (key === 'category') { state.category = ''; }
            if (key === 'min') { state.minPrice = ''; $('price-min').value = ''; }
            if (key === 'max') { state.maxPrice = ''; $('price-max').value = ''; }
            if (key === 'sort') { state.sort = 'default'; $('sort-select').value = 'default'; }
            state.page = 1;
            loadProducts();
            return;
        }
        var wish = e.target.closest('[data-wish-id]');
        if (wish) { e.preventDefault(); toggleWish(wish.dataset.wishId); return; }
        var remove = e.target.closest('[data-wish-remove]');
        if (remove) { toggleWish(remove.dataset.wishRemove); return; }
        var add = e.target.closest('[data-wish-add]');
        if (add) { addToCart(add.dataset.wishAdd, 1, false); return; }
        var order = e.target.closest('[data-order-id]');
        if (order) { showOrderDetails(order.dataset.orderId); }
    });

    // ── Wishlist ───────────────────────────────────────────────────────────
    async function loadWishlist() {
        try {
            var items = await S.api('/api/wishlist');
            state.wishlist = items.map(function (p) { return p.id; });
            items.forEach(function (p) { state.products[p.id] = p; });
            renderWishlist(items);
            document.querySelectorAll('[data-wish-id]').forEach(function (btn) {
                var on = state.wishlist.indexOf(Number(btn.dataset.wishId)) !== -1;
                btn.classList.toggle('card__wish--active', on);
                btn.textContent = on ? '♥' : '♡';
            });
        } catch (e) { /* keep empty */ }
    }
    function renderWishlist(items) {
        var host = $('wishlist-list');
        if (!host) return;
        host.innerHTML = items.length ? items.map(function (p) {
            return '<div class="ss-wish-row" data-wish-row="' + p.id + '">' +
                '<img src="' + esc(p.image) + '" alt="">' +
                '<div><strong>' + esc(p.name) + '</strong><span>' + S.formatPrice(p.price) + '</span></div>' +
                '<div style="display:flex;flex-direction:column;gap:4px">' +
                '<button class="btn btn--secondary ss-wish-btn" data-wish-add="' + p.id + '">' + t('add') + '</button>' +
                '<button class="btn btn--secondary ss-wish-remove" data-wish-remove="' + p.id + '" aria-label="' + t('clear') + '">×</button></div></div>';
        }).join('') : '<p class="ss-muted">' + t('noFavorites') + '</p>';
    }
    async function toggleWish(id) {
        var pid = Number(id);
        var on = state.wishlist.indexOf(pid) !== -1;
        try {
            await S.api('/api/wishlist/' + pid, { method: on ? 'DELETE' : 'POST' });
            state.wishlist = on ? state.wishlist.filter(function (x) { return x !== pid; }) : state.wishlist.concat([pid]);
            document.querySelectorAll('[data-wish-id="' + pid + '"]').forEach(function (btn) {
                var active = !on;
                btn.classList.toggle('card__wish--active', active);
                btn.textContent = active ? '♥' : '♡';
            });
            if (state.activeProduct && state.activeProduct.id === pid) {
                $('pd-wish').classList.toggle('product-detail__wish--active', !on);
                $('pd-wish').textContent = !on ? '♥' : '♡';
            }
            loadWishlist();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('pd-wish').addEventListener('click', function () {
        if (state.activeProduct) toggleWish(state.activeProduct.id);
    });
    if ($('pd-notify-form')) $('pd-notify-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!state.activeProduct) return;
        var btn = this.querySelector('[type="submit"]');
        btn.disabled = true;
        try {
            await S.api('/api/products/' + state.activeProduct.id + '/notify', {
                method: 'POST', body: { email: $('pd-notify-email').value.trim() }
            });
            S.toast(t('notifyDone'));
            this.hidden = true;
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });

    // ── Cart ────────────────────────────────────────────────────────────────
    async function loadCart() {
        try { setCart(await S.api('/api/cart')); }
        catch (e) { renderCart(); }
    }
    function setCart(cart) { state.cart = cart; renderCart(); }

    function renderCart() {
        var items = state.cart.items || [];
        var badge = $('cart-badge');
        var count = state.cart.count || 0;
        badge.textContent = count > 99 ? '99+' : count;
        badge.classList.toggle('header__cart-badge--visible', count > 0);
        $('cart-total').dataset.usd = state.cart.total || 0;
        $('cart-total').textContent = S.formatPrice(state.cart.total || 0);

        if (!items.length) {
            $('cart-body').innerHTML = '<p class="cart-drawer__empty">' + t('cartEmpty') + '</p>';
            return;
        }
        $('cart-body').innerHTML = items.map(function (item) {
            return '<div class="cart-item" data-pid="' + item.productId + '">' +
                '<div class="cart-item__thumb"><img src="' + esc(item.image) + '" alt="' + esc(item.name) + '"></div>' +
                '<div class="cart-item__info"><span class="cart-item__name">' + esc(item.name) + '</span>' +
                '<span class="cart-item__price" data-usd="' + item.price + '">' + S.formatPrice(item.price) + ' ' + t('each') + '</span></div>' +
                '<div class="cart-item__controls">' +
                '<button class="cart-item__ctrl-btn cart-item__ctrl-btn--minus" data-pid="' + item.productId + '">−</button>' +
                '<span class="cart-item__qty">' + item.quantity + '</span>' +
                '<button class="cart-item__ctrl-btn cart-item__ctrl-btn--plus" data-pid="' + item.productId + '">+</button></div>' +
                '<span class="cart-item__subtotal" data-usd="' + item.subtotal + '">' + S.formatPrice(item.subtotal) + '</span>' +
                '<button class="cart-item__remove" data-pid="' + item.productId + '" title="Remove"><img src="/img/trash.svg" class="cart-item__remove-icon" alt="Remove"></button></div>';
        }).join('');
    }

    function openCart() {
        $('cart-drawer').classList.add('cart-drawer--open');
        $('cart-backdrop').classList.add('cart-drawer__backdrop--visible');
    }
    function closeCart() {
        $('cart-drawer').classList.remove('cart-drawer--open');
        $('cart-backdrop').classList.remove('cart-drawer__backdrop--visible');
    }
    $('nav-cart-btn').addEventListener('click', function (e) { e.preventDefault(); openCart(); });
    $('sidebar-cart').addEventListener('click', function (e) { e.preventDefault(); openCart(); });
    $('cart-close').addEventListener('click', closeCart);
    $('cart-backdrop').addEventListener('click', closeCart);

    function getQty(cid) {
        var el = document.querySelector('.card__qty-num[data-cid="' + cid + '"]');
        return el ? parseInt(el.textContent, 10) || 1 : 1;
    }
    function setQty(cid, val) {
        val = Math.max(1, Math.min(99, val));
        document.querySelectorAll('.card__qty-num[data-cid="' + cid + '"]').forEach(function (el) { el.textContent = val; });
    }

    async function addToCart(id, qty, open) {
        try {
            setCart(await S.api('/api/cart/items', { method: 'POST', body: { productId: Number(id), quantity: qty } }));
            flashBadge();
            S.toast(t('itemAdded'));
            if (open) openCart();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    async function changeCartQty(pid, delta) {
        var item = state.cart.items.find(function (i) { return i.productId === Number(pid); });
        if (!item) return;
        try {
            setCart(await S.api('/api/cart/items/' + pid, {
                method: 'PUT', body: { productId: Number(pid), quantity: item.quantity + delta }
            }));
        } catch (e) { S.toast(e.message, 'error'); }
    }
    function flashBadge() {
        var b = $('cart-badge');
        b.style.transform = 'scale(1.4)';
        setTimeout(function () { b.style.transform = ''; }, 200);
    }

    document.addEventListener('click', function (e) {
        var minus = e.target.closest('.card__qty-btn--minus');
        var plus = e.target.closest('.card__qty-btn--plus');
        var add = e.target.closest('.card__add-btn');
        var buy = e.target.closest('.card__buy-btn');
        var cMinus = e.target.closest('.cart-item__ctrl-btn--minus');
        var cPlus = e.target.closest('.cart-item__ctrl-btn--plus');
        var remove = e.target.closest('.cart-item__remove');
        if (minus) { setQty(minus.dataset.cid, getQty(minus.dataset.cid) - 1); return; }
        if (plus) { setQty(plus.dataset.cid, getQty(plus.dataset.cid) + 1); return; }
        if (add) { addToCart(add.dataset.cid, getQty(add.dataset.cid), false); return; }
        if (buy) { addToCart(buy.dataset.cid, getQty(buy.dataset.cid), true); return; }
        if (cMinus) { changeCartQty(cMinus.dataset.pid, -1); return; }
        if (cPlus) { changeCartQty(cPlus.dataset.pid, 1); return; }
        if (remove) {
            S.api('/api/cart/items/' + remove.dataset.pid, { method: 'DELETE' })
                .then(setCart).catch(function (err) { S.toast(err.message, 'error'); });
        }
    });

    // ── Checkout ───────────────────────────────────────────────────────────
    function openCheckout() {
        if (!state.cart.items.length) { S.toast('Tu carrito está vacío', 'error'); return; }
        $('checkout-summary').textContent = state.cart.count + ' × ' + S.formatPrice(state.cart.total) +
            (state.site && state.site.freeShippingThreshold > 0 && state.cart.total < state.site.freeShippingThreshold
                ? ' · ' + t('freeOver') + ' ' + S.formatPrice(state.site.freeShippingThreshold)
                : '');
        $('checkout-form').hidden = false;
        $('order-success').hidden = true;
        var form = $('checkout-form');
        var me = S.user() || {};
        form.elements.customerName.value = me.name && me.name !== 'Guest' ? me.name : '';
        form.elements.email.value = me.email && !me.email.endsWith('.local') ? me.email : '';
        renderCheckoutAddresses();
        if (S.token() && !state.addresses.length)
            loadAddresses().then(renderCheckoutAddresses);
        $('coupon-code').value = state.couponCode;
        openModal('checkout-modal');
        refreshQuote();
    }
    function renderCheckoutAddresses() {
        var wrap = $('checkout-address-wrap');
        var saveWrap = $('checkout-save-address-wrap');
        var select = $('checkout-address-select');
        if (!S.token()) {
            wrap.hidden = true;
            saveWrap.hidden = true;
            return;
        }
        saveWrap.hidden = false;
        if (!state.addresses.length) {
            wrap.hidden = true;
            return;
        }
        wrap.hidden = false;
        select.innerHTML = state.addresses.map(function (a) {
            return '<option value="' + a.id + '"' + (a.isDefault ? ' selected' : '') + '>' +
                esc(a.label) + ' — ' + esc(a.recipient) + ', ' + esc(a.line1) + ', ' + esc(a.city) + '</option>';
        }).join('');
        var def = state.addresses.find(function (a) { return a.isDefault; }) || state.addresses[0];
        if (def) fillCheckoutFromAddress(def);
    }
    function fillCheckoutFromAddress(a) {
        var form = $('checkout-form');
        if (!a || !form) return;
        if (!$('checkout-address-select').value) return;
        form.elements.customerName.value = a.recipient || form.elements.customerName.value;
        form.elements.phone.value = a.phone || '';
        form.elements.country.value = a.country || '';
        form.elements.address.value = a.line1 || '';
        form.elements.city.value = a.city || '';
        form.elements.zip.value = a.zip || '';
    }
    $('checkout-address-select').addEventListener('change', function () {
        var a = state.addresses.find(function (x) { return x.id === Number(this.value); }.bind(this));
        if (a) fillCheckoutFromAddress(a);
    });
    function renderBreakdown(quote) {
        var host = $('checkout-breakdown');
        if (!host) return;
        quote = quote || {
            subtotal: state.cart.total, discount: 0, shipping: 0, tax: 0,
            total: state.cart.total
        };
        var rows =
            '<div class="ss-breakdown__row"><span>' + t('subtotal') + '</span><span>' + S.formatPrice(quote.subtotal) + '</span></div>';
        if (quote.discount > 0)
            rows += '<div class="ss-breakdown__row ss-breakdown__row--discount"><span>' + t('discount') +
                (quote.couponCode ? ' (' + esc(quote.couponCode) + ')' : '') + '</span><span>−' +
                S.formatPrice(quote.discount) + '</span></div>';
        rows += '<div class="ss-breakdown__row"><span>' + t('shipping') + '</span><span>' +
            (quote.shipping > 0 ? S.formatPrice(quote.shipping) : t('free')) + '</span></div>';
        rows += '<div class="ss-breakdown__row"><span>' + t('tax') + '</span><span>' +
            S.formatPrice(quote.tax) + '</span></div>';
        rows += '<div class="ss-breakdown__row ss-breakdown__row--total"><span>' + t('total') + '</span><span>' +
            S.formatPrice(quote.total) + '</span></div>';
        host.innerHTML = rows;
    }
    async function refreshQuote() {
        var msg = $('coupon-msg');
        try {
            var quote = await S.api('/api/checkout/quote', {
                method: 'POST', body: { couponCode: state.couponCode }
            });
            state.quote = quote;
            renderBreakdown(quote);
            if (quote.couponError) {
                msg.textContent = quote.couponError;
                msg.classList.add('ss-coupon-msg--error');
            } else if (quote.couponCode) {
                msg.textContent = quote.couponCode + ' ✓';
                msg.classList.remove('ss-coupon-msg--error');
            } else {
                msg.textContent = '';
                msg.classList.remove('ss-coupon-msg--error');
            }
        } catch (e) {
            state.quote = null;
            renderBreakdown(null);
        }
    }
    $('coupon-apply').addEventListener('click', function () {
        state.couponCode = $('coupon-code').value.trim().toUpperCase();
        $('coupon-code').value = state.couponCode;
        refreshQuote();
    });
    $('coupon-code').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); $('coupon-apply').click(); }
    });
    // ── Accessible modal open/close ─────────────────────────────────────────
    var modalReturnFocus = null;
    function focusables(root) {
        return Array.prototype.filter.call(
            root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
            function (el) { return el.offsetParent !== null || el.getClientRects().length > 0; });
    }
    function openModal(id) {
        var m = $(id);
        if (!m) return;
        modalReturnFocus = document.activeElement;
        m.classList.add('ss-modal--open');
        m.setAttribute('aria-hidden', 'false');
        var targets = focusables(m);
        if (targets.length) targets[0].focus();
    }
    function closeModal(id) {
        var m = $(id);
        if (!m) return;
        m.classList.remove('ss-modal--open');
        m.setAttribute('aria-hidden', 'true');
        if (modalReturnFocus && modalReturnFocus.focus) modalReturnFocus.focus();
        modalReturnFocus = null;
    }
    document.addEventListener('keydown', function (e) {
        var open = document.querySelector('.ss-modal.ss-modal--open');
        if (!open) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            closeModal(open.id);
            return;
        }
        if (e.key !== 'Tab') return;
        var targets = focusables(open);
        if (!targets.length) return;
        var first = targets[0], last = targets[targets.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    });
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
        btn.addEventListener('click', function () { closeModal(btn.dataset.closeModal); });
    });
    $('cart-checkout').addEventListener('click', openCheckout);
    $('checkout-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        var form = e.target;
        var body = {
            customerName: form.elements.customerName.value.trim(),
            email: form.elements.email.value.trim(),
            address: form.elements.address.value.trim(),
            city: form.elements.city.value.trim(),
            zip: form.elements.zip.value.trim(),
            phone: form.elements.phone.value.trim(),
            country: form.elements.country.value.trim(),
            note: form.elements.note.value.trim(),
            paymentMethod: form.elements.paymentMethod.value,
            couponCode: state.couponCode || null
        };
        var btn = $('checkout-submit');
        btn.disabled = true;
        btn.textContent = t('processing');
        try {
            var order = await S.api('/api/checkout', { method: 'POST', body: body });
            form.hidden = true;
            $('order-success').hidden = false;
            $('order-success-text').textContent = 'Order ' + order.number + ' · ' + S.formatPrice(order.total) +
                ' · We will send a confirmation to ' + order.email + '.';
            $('order-success-track').href = '/track.html?number=' + encodeURIComponent(order.number);
            setCart({ items: [], count: 0, total: 0 });
            state.quote = null;
            state.couponCode = '';
            $('coupon-code').value = '';
            $('coupon-msg').textContent = '';
            closeCart();
            loadProducts();
            loadOrders();
            loadReturns();
            if (S.token() && $('checkout-save-address').checked) {
                try {
                    await S.api('/api/addresses', {
                        method: 'POST',
                        body: {
                            label: 'Home', recipient: body.customerName, phone: body.phone,
                            line1: body.address, city: body.city, zip: body.zip, country: body.country
                        }
                    });
                    S.toast(t('addressSaved'));
                    await loadAddresses();
                } catch (e) { /* the order already exists, keep it quiet */ }
                $('checkout-save-address').checked = false;
            }
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
        btn.textContent = t('placeOrder');
    });

    // ── Product detail ──────────────────────────────────────────────────────
    document.addEventListener('click', function (e) {
        var panel = $('product-detail');
        if (panel.classList.contains('product-detail--open')) return;
        var card = e.target.closest('.shop__card');
        if (!card || e.target.closest('.card__actions') || e.target.closest('[data-wish-id]')) return;
        var p = state.products[card.dataset.id];
        if (p) openDetail(p);
    });

    function updateCanonical(product) {
        var link = document.getElementById('canonical-link');
        if (!link) return;
        link.href = product && product.slug
            ? window.location.origin + '/p/' + encodeURIComponent(product.slug)
            : window.location.origin + window.location.pathname + window.location.search;
    }

    function setProductUrl(p) {
        var params = new URLSearchParams(window.location.search);
        if (p && p.slug) params.set('product', p.slug);
        else params.delete('product');
        var qs = params.toString();
        history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
        updateCanonical(p);
    }

    function setProductStructuredData(p) {
        var el = document.getElementById('product-jsonld');
        if (!p) { if (el) el.remove(); return; }
        if (!el) {
            el = document.createElement('script');
            el.type = 'application/ld+json';
            el.id = 'product-jsonld';
            document.head.appendChild(el);
        }
        el.textContent = JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: p.name,
            description: p.description,
            image: new URL(p.image, window.location.origin).href,
            sku: 'SS-' + p.id,
            category: p.category,
            brand: { '@type': 'Brand', name: 'Stuffsus' },
            aggregateRating: p.reviewCount > 0 ? {
                '@type': 'AggregateRating',
                ratingValue: p.rating,
                reviewCount: p.reviewCount
            } : undefined,
            offers: {
                '@type': 'Offer',
                url: window.location.href,
                priceCurrency: 'USD',
                price: Number(p.price).toFixed(2),
                availability: p.stock > 0
                    ? 'https://schema.org/InStock'
                    : 'https://schema.org/OutOfStock'
            }
        });
    }

    function openDetail(p) {
        state.activeProduct = p;
        state.detailQty = 1;
        $('pd-title').textContent = p.name;
        $('pd-price').textContent = S.formatPrice(p.price);
        $('pd-price').dataset.usd = p.price;
        $('pd-badge').textContent = p.category;
        $('pd-category').textContent = p.category;
        $('pd-spec-cat').textContent = p.category;
        $('pd-rating').textContent = p.rating.toFixed(1);
        $('pd-reviews').textContent = '(' + S.reviewsLabel(p.reviewCount) + ')';
        $('pd-main-img').src = p.image;
        $('pd-main-img').alt = p.name;
        $('pd-desc').textContent = p.description;
        $('pd-stock').textContent = p.stock > 0
            ? t('inStock') + ' (' + p.stock + ')' : t('outOfStock');
        if ($('pd-notify-form')) {
            $('pd-notify-form').hidden = p.stock > 0;
            $('pd-notify-email').value = (S.user() || {}).email || '';
        }
        if (state.site)
            $('pd-shipping').textContent = state.site.freeShippingThreshold > 0
                ? t('freeOver') + ' ' + S.formatPrice(state.site.freeShippingThreshold)
                : t('freeShipping');
        $('pd-qty').textContent = '1';
        $('pd-thumbs').innerHTML = [0, 1, 2].map(function (i) {
            return '<div class="product-detail__thumb' + (i === 0 ? ' product-detail__thumb--active' : '') +
                '"><img src="' + esc(p.image) + '" alt="' + esc(p.name) + '"></div>';
        }).join('');
        renderStars(p.rating);
        var wishedDetail = state.wishlist.indexOf(p.id) !== -1;
        $('pd-wish').classList.toggle('product-detail__wish--active', wishedDetail);
        $('pd-wish').textContent = wishedDetail ? '♥' : '♡';
        setProductUrl(p);
        setProductStructuredData(p);
        document.title = p.name + ' — ' + ((state.site && state.site.brand) || 'Stuffsus');
        var sw = window.innerWidth - document.documentElement.clientWidth;
        document.body.style.paddingRight = sw + 'px';
        document.body.style.overflow = 'hidden';
        $('product-detail').classList.add('product-detail--open');
        state.viewed++;
        rememberViewed(p);
        closeReviewForm();
        loadReviews(p.id);
        loadRelated(p.id);
    }
    function closeDetail() {
        var panel = $('product-detail');
        panel.classList.add('product-detail--closing');
        setProductUrl(null);
        setProductStructuredData(null);
        if (state.site) document.title = state.site.brand + ' — ' + state.site.tagline;
        setTimeout(function () {
            panel.classList.remove('product-detail--open', 'product-detail--closing');
            document.body.style.paddingRight = '';
            document.body.style.overflow = '';
        }, 340);
    }
    function rememberViewed(product) {
        var snapshot = {
            id: product.id, name: product.name, image: product.image, price: product.price,
            rating: product.rating, reviewCount: product.reviewCount, slug: product.slug
        };
        var items = [];
        try { items = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { items = []; }
        if (!Array.isArray(items)) items = [];
        items = items.filter(function (item) { return item && item.id !== product.id; });
        items.unshift(snapshot);
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(items.slice(0, 8))); }
        catch (e) { /* storage disabled */ }
        renderRecent();
    }

    function renderRecent() {
        var section = $('recent-section');
        var host = $('recent-products');
        if (!section || !host) return;
        var items = [];
        try { items = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { items = []; }
        if (!Array.isArray(items)) items = [];
        section.hidden = items.length === 0;
        host.innerHTML = items.map(function (p) {
            return '<button type="button" class="recent__card" data-recent-id="' + p.id + '">' +
                '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" loading="lazy">' +
                '<strong class="recent__name">' + esc(p.name) + '</strong>' +
                '<span class="recent__meta">★ ' + Number(p.rating || 0).toFixed(1) + ' · ' +
                S.formatPrice(p.price) + '</span></button>';
        }).join('');
    }

    $('recent-products').addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-recent-id]');
        if (!btn) return;
        try {
            var p = await S.api('/api/products/' + btn.dataset.recentId);
            state.products[p.id] = p;
            openDetail(p);
        } catch (err) { S.toast(err.message, 'error'); }
    });

    async function loadRelated(id) {
        var host = $('pd-related');
        var grid = $('pd-related-grid');
        if (!host || !grid) return;
        host.hidden = true;
        grid.innerHTML = '';
        try {
            var items = await S.api('/api/products/' + id + '/related?limit=4');
            if (!state.activeProduct || state.activeProduct.id !== id) return;
            items.forEach(function (p) { state.products[p.id] = p; });
            if (!items.length) return;
            grid.innerHTML = items.map(function (p) {
                return '<button type="button" class="pd-related__card" data-related-id="' + p.id + '">' +
                    '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" loading="lazy">' +
                    '<strong>' + esc(p.name) + '</strong>' +
                    '<span>★ ' + p.rating.toFixed(1) + ' · ' + S.formatPrice(p.price) + '</span></button>';
            }).join('');
            host.hidden = false;
        } catch (e) { host.hidden = true; }
    }

    $('pd-related-grid').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-related-id]');
        if (!btn) return;
        var p = state.products[btn.dataset.relatedId];
        if (!p) return;
        openDetail(p);
        var panel = document.querySelector('.product-detail__panel');
        if (panel) panel.scrollTop = 0;
    });

    function renderStars(rating) {
        var html = '';
        for (var i = 1; i <= 5; i++) {
            var pct = Math.round(Math.min(1, Math.max(0, rating - (i - 1))) * 100);
            html += '<svg class="product-detail__star" viewBox="0 0 20 20"><defs><linearGradient id="gs' + i + '">' +
                '<stop offset="' + pct + '%" stop-color="#f5a623"/><stop offset="' + pct + '%" stop-color="#e0e0e0"/>' +
                '</linearGradient></defs><polygon fill="url(#gs' + i + ')" points="10,1 12.9,7 19.5,7.6 14.5,12 16.2,18.5 10,15 3.8,18.5 5.5,12 0.5,7.6 7.1,7"/></svg>';
        }
        $('pd-stars').innerHTML = html;
    }
    $('pd-thumbs').addEventListener('click', function (e) {
        var thumb = e.target.closest('.product-detail__thumb');
        if (!thumb) return;
        $('pd-thumbs').querySelectorAll('.product-detail__thumb').forEach(function (t) { t.classList.remove('product-detail__thumb--active'); });
        thumb.classList.add('product-detail__thumb--active');
        $('pd-main-img').src = thumb.querySelector('img').src;
    });
    $('pd-minus').addEventListener('click', function () { state.detailQty = Math.max(1, state.detailQty - 1); $('pd-qty').textContent = state.detailQty; });
    $('pd-plus').addEventListener('click', function () { state.detailQty = Math.min(99, state.detailQty + 1); $('pd-qty').textContent = state.detailQty; });
    $('pd-add').addEventListener('click', function () {
        if (!state.activeProduct) return;
        addToCart(state.activeProduct.id, state.detailQty, false);
        this.textContent = 'Added!';
        var btn = this;
        setTimeout(function () { btn.textContent = LANG[S.lang()].add; }, 1200);
    });
    $('pd-buy').addEventListener('click', function () {
        if (!state.activeProduct) return;
        var qty = state.detailQty;
        closeDetail();
        addToCart(state.activeProduct.id, qty, true);
    });
    $('pd-close').addEventListener('click', closeDetail);
    $('pd-backdrop').addEventListener('click', closeDetail);

    // ── Product reviews ────────────────────────────────────────────────────
    var reviewState = { rating: 5 };

    function reviewStars(rating) {
        var value = Math.max(0, Math.min(5, Number(rating) || 0));
        var rounded = Math.round(value * 2) / 2;
        var out = '';
        for (var i = 1; i <= 5; i++) {
            out += rounded >= i ? '★' : (rounded >= i - 0.5 ? '★' : '☆');
        }
        return out;
    }

    function reviewCard(r) {
        var badge = r.isApproved
            ? '<span class="pd-review__badge">' + esc(t('verifiedBuyer')) + '</span>' : '';
        var title = r.title
            ? '<div class="pd-review__title">' + esc(r.title) + '</div>' : '';
        var actions = r.isMine
            ? '<div class="pd-review__actions"><button type="button" class="pd-review__delete" data-review-delete="' +
              r.id + '">' + esc(t('reviewDelete')) + '</button></div>' : '';
        return '<article class="pd-review">' +
            '<div class="pd-review__top"><div class="pd-review__author">' + esc(r.authorName) + badge + '</div>' +
            '<span class="pd-review__date">' + new Date(r.createdAt).toLocaleDateString(document.documentElement.lang) +
            '</span></div>' +
            '<div class="pd-review__stars" aria-label="' + esc(String(r.rating)) + ' / 5">' + reviewStars(r.rating) + '</div>' +
            title +
            '<p class="pd-review__body">' + esc(r.body) + '</p>' +
            actions + '</article>';
    }

    function renderReviewSection(data) {
        var summary = data.summary || {};
        $('pd-rev-avg').textContent = Number(summary.average || 0).toFixed(1);
        $('pd-rev-stars').innerHTML = '<span class="pd-reviews__star" style="color:#f5a623;font-size:.9rem;letter-spacing:1px">' +
            reviewStars(summary.average) + '</span>';
        $('pd-rev-count').textContent = Number(summary.count || 0).toLocaleString() + ' ' + t('ratings');

        var dist = summary.distribution || [];
        var written = dist.reduce(function (a, b) { return a + b; }, 0);
        $('pd-rev-dist').innerHTML = written ? [5, 4, 3, 2, 1].map(function (star) {
            var n = dist[star - 1] || 0;
            var pct = Math.round(n / written * 100);
            return '<div class="pd-reviews__bar"><span class="pd-reviews__bar-label">' + star + '★</span>' +
                '<span class="pd-reviews__bar-track"><span class="pd-reviews__bar-fill" style="width:' + pct + '%"></span></span>' +
                '<span class="pd-reviews__bar-count">' + n + '</span></div>';
        }).join('') : '';

        var items = [];
        if (data.mine && !data.mine.isApproved) items.push(data.mine);
        (data.items || []).forEach(function (r) {
            if (!data.mine || r.id !== data.mine.id) items.push(r);
        });
        $('pd-rev-list').innerHTML = items.length
            ? items.map(reviewCard).join('')
            : '<p class="pd-reviews__empty">' + esc(t('reviewsEmpty')) + '</p>';
    }

    async function loadReviews(productId) {
        state.reviewData = null;
        $('pd-rev-list').innerHTML = '<p class="pd-reviews__empty">…</p>';
        try {
            var data = await S.api('/api/products/' + productId + '/reviews');
            if (!state.activeProduct || state.activeProduct.id !== productId) return;
            state.reviewData = data;
            renderReviewSection(data);
        } catch (e) {
            if (state.activeProduct && state.activeProduct.id === productId)
                $('pd-rev-list').innerHTML = '<p class="pd-reviews__empty">' + esc(e.message) + '</p>';
        }
    }

    function setReviewRating(value) {
        reviewState.rating = value;
        $('pd-review-stars').querySelectorAll('.pd-review-star').forEach(function (btn) {
            btn.classList.toggle('pd-review-star--active', Number(btn.dataset.rating) <= value);
        });
        $('pd-review-rating').value = value;
    }

    function showReviewMessage(text, kind) {
        var msg = $('pd-review-msg');
        msg.textContent = text || '';
        msg.className = 'pd-review-form__msg' + (kind ? ' pd-review-form__msg--' + kind : '');
    }

    function openReviewForm() {
        var mine = state.reviewData && state.reviewData.mine;
        setReviewRating(mine ? mine.rating : 5);
        $('pd-review-title').value = mine ? mine.title : '';
        $('pd-review-body').value = mine ? mine.body : '';
        showReviewMessage('');
        $('pd-review-form').hidden = false;
        $('pd-rev-write').hidden = true;
        $('pd-review-body').focus();
    }

    function closeReviewForm() {
        $('pd-review-form').hidden = true;
        $('pd-rev-write').hidden = false;
        showReviewMessage('');
    }

    $('pd-review-stars').innerHTML = [1, 2, 3, 4, 5].map(function (star) {
        return '<button type="button" class="pd-review-star" data-rating="' + star +
            '" aria-label="' + star + ' de 5">★</button>';
    }).join('');
    setReviewRating(5);

    $('pd-rev-write').addEventListener('click', openReviewForm);
    $('pd-review-cancel').addEventListener('click', closeReviewForm);
    $('pd-review-stars').addEventListener('click', function (e) {
        var btn = e.target.closest('.pd-review-star');
        if (btn) setReviewRating(Number(btn.dataset.rating));
    });
    $('pd-review-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!state.activeProduct) return;
        var text = $('pd-review-body').value.trim();
        if (text.length < 10) {
            showReviewMessage(t('reviewBodyPlaceholder'), 'error');
            return;
        }
        var btn = $('pd-review-submit');
        btn.disabled = true;
        try {
            var res = await S.api('/api/products/' + state.activeProduct.id + '/reviews', {
                method: 'POST',
                body: {
                    rating: reviewState.rating,
                    title: $('pd-review-title').value.trim(),
                    body: text
                }
            });
            closeReviewForm();
            S.toast(res.message || t('reviewPending'));
            await loadReviews(state.activeProduct.id);
        } catch (err) {
            showReviewMessage(err.message, 'error');
        }
        btn.disabled = false;
    });
    $('pd-rev-list').addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-review-delete]');
        if (!btn || !state.activeProduct) return;
        if (!window.confirm(t('reviewDelete') + '?')) return;
        try {
            await S.api('/api/products/' + state.activeProduct.id + '/reviews/mine', { method: 'DELETE' });
            closeReviewForm();
            await loadReviews(state.activeProduct.id);
        } catch (err) { S.toast(err.message, 'error'); }
    });

    // ── Account panel ──────────────────────────────────────────────────────
    function setUserDisplay(u) {
        if (!u) return;
        var initial = (u.name || '?').charAt(0).toUpperCase();
        $('user-name-display').textContent = u.name;
        $('user-avatar-display').textContent = initial;
        $('nav-user-initial').textContent = initial;
        $('nav-user-initial').style.display = 'flex';
        $('nav-user-icon').style.display = 'none';
        $('user-email-display').textContent = u.email || '';
        var verifyBanner = $('verify-banner');
        if (verifyBanner) verifyBanner.hidden = !!u.emailVerified || u.role === 'Admin';
        if ($('user-admin-link')) $('user-admin-link').hidden = u.role !== 'Admin';
    }
    function openPanel() {
        updateStats();
        loadOrders();
        loadReturns();
        loadAddresses();
        var sw = window.innerWidth - document.documentElement.clientWidth;
        document.body.style.paddingRight = sw + 'px';
        document.body.style.overflow = 'hidden';
        $('user-panel').classList.add('user-panel--open');
    }
    function closePanel() {
        var panel = $('user-panel');
        panel.classList.add('user-panel--closing');
        setTimeout(function () {
            panel.classList.remove('user-panel--open', 'user-panel--closing');
            document.body.style.paddingRight = '';
            document.body.style.overflow = '';
            $('lang-picker').style.display = 'none';
            $('curr-picker').style.display = 'none';
        }, 340);
    }
    $('nav-user-btn').addEventListener('click', function (e) { e.preventDefault(); openPanel(); });
    $('sidebar-account').addEventListener('click', function (e) { e.preventDefault(); openPanel(); });
    $('footer-orders').addEventListener('click', function (e) { e.preventDefault(); openPanel(); });
    $('user-close').addEventListener('click', closePanel);
    $('user-backdrop').addEventListener('click', closePanel);
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            if ($('product-detail').classList.contains('product-detail--open')) closeDetail();
            if ($('user-panel').classList.contains('user-panel--open')) closePanel();
            closeModal('checkout-modal');
        }
    });

    $('user-edit-btn').addEventListener('click', function () {
        $('user-name-edit').style.display = 'flex';
        var me = S.user() || {};
        $('user-name-input').value = me.name || '';
        $('user-email-input').value = me.email || '';
        setTimeout(function () { $('user-name-input').focus(); }, 50);
    });
    async function saveProfile() {
        var name = $('user-name-input').value.trim();
        var email = $('user-email-input').value.trim();
        if (name.length < 2) { S.toast('El nombre debe tener al menos 2 caracteres', 'error'); return; }
        if (!email || email.indexOf('@') < 1) { S.toast('Introduce un email válido', 'error'); return; }
        try {
            var me = await S.api('/api/auth/me', { method: 'PUT', body: { name: name, email: email } });
            S.setSession({ token: S.token(), user: me });
            setUserDisplay(me);
            $('user-name-edit').style.display = 'none';
            S.toast(t('profileUpdated'));
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('user-save-btn').addEventListener('click', saveProfile);
    $('user-name-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') saveProfile();
        if (e.key === 'Escape') $('user-name-edit').style.display = 'none';
    });
    $('user-email-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') saveProfile();
        if (e.key === 'Escape') $('user-name-edit').style.display = 'none';
    });
    $('password-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        var form = e.target;
        var current = form.elements.currentPassword.value;
        var next = form.elements.newPassword.value;
        if (next !== form.elements.confirmPassword.value) {
            S.toast(t('passwordMismatch'), 'error');
            return;
        }
        var btn = form.querySelector('[type="submit"]');
        btn.disabled = true;
        try {
            await S.api('/api/auth/change-password', {
                method: 'POST', body: { currentPassword: current, newPassword: next }
            });
            form.reset();
            S.toast(t('passwordUpdated'));
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });

    $('verify-resend').addEventListener('click', async function () {
        var btn = $('verify-resend');
        btn.disabled = true;
        try {
            await S.api('/api/auth/verify-email/resend', { method: 'POST', body: {} });
            S.toast(t('verifySent'));
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });

    async function loadOrders() {
        try {
            var orders = await S.api('/api/orders');
            state.orders = orders;
            $('user-orders-list').innerHTML = orders.length ? orders.map(function (o) {
                return '<div class="ss-order-row" data-order-id="' + o.id + '" style="cursor:pointer" title="' + t('myOrders') + '"><div><strong>' + esc(o.number) + '</strong>' +
                    '<span class="ss-muted">' + new Date(o.createdAt).toLocaleDateString() + ' · ' + o.items.length + ' ' + t('cart').toLowerCase() + '</span></div>' +
                    '<div><strong>' + S.formatPrice(o.total) + '</strong><span class="ss-status ss-status--' + esc(o.status.toLowerCase()) + '">' + esc(statusLabel(o.status)) + '</span></div></div>';
            }).join('') : '<p class="ss-muted">' + t('noOrders') + '</p>';
        } catch (e) { /* ignore */ }
    }

    async function loadReturns() {
        if (!S.token()) return;
        var host = $('user-returns-list');
        if (!host) return;
        try {
            var returns = await S.api('/api/returns');
            state.returns = returns;
            host.innerHTML = returns.length ? returns.map(function (r) {
                var names = (r.items || []).map(function (i) {
                    return i.quantity + ' × ' + i.productName;
                }).join(', ');
                var canCancel = r.status === 'Requested';
                return '<div class="ss-order-row ss-return-row"><div><strong>' + esc(r.orderNumber || '') +
                    '</strong><span class="ss-muted">' + esc(names) + '</span></div>' +
                    '<div><strong>' + S.formatPrice(r.refundAmount) + '</strong>' +
                    '<span class="ss-status ss-return-status ss-status--' + esc(String(r.status).toLowerCase()) + '">' +
                    esc(returnStatusLabel(r.status)) + '</span>' +
                    (canCancel ? '<button type="button" class="btn btn--secondary ss-row-btn ss-row-btn--danger" data-cancel-return="' +
                        r.id + '">' + t('returnCancel') + '</button>' : '') + '</div></div>';
            }).join('') : '<p class="ss-muted">' + t('noReturns') + '</p>';
        } catch (e) { /* ignore */ }
    }

    async function loadAddresses() {
        if (!S.token()) return;
        try {
            state.addresses = await S.api('/api/addresses');
            renderAddresses();
        } catch (e) { /* ignore */ }
    }
    function renderAddresses() {
        var host = $('user-addresses-list');
        if (!host) return;
        host.innerHTML = state.addresses.length ? state.addresses.map(function (a) {
            return '<div class="ss-address-row' + (a.isDefault ? ' ss-address-row--default' : '') + '">' +
                '<div class="ss-address-row__main"><strong>' + esc(a.label) +
                (a.isDefault ? ' · ' + t('defaultAddress') : '') + '</strong>' +
                '<span class="ss-muted">' + esc(a.recipient) + ' · ' + esc(a.line1) +
                (a.city ? ', ' + esc(a.city) : '') + (a.zip ? ' ' + esc(a.zip) : '') +
                (a.country ? ', ' + esc(a.country) : '') + (a.phone ? ' · ' + esc(a.phone) : '') + '</span></div>' +
                '<div class="ss-address-row__actions">' +
                (!a.isDefault ? '<button type="button" class="btn btn--secondary ss-row-btn" data-address-default="' + a.id + '">' +
                    t('makeDefault') + '</button>' : '') +
                '<button type="button" class="btn btn--secondary ss-row-btn ss-row-btn--danger" data-address-delete="' + a.id + '">' +
                t('deleteAddress') + '</button></div></div>';
        }).join('') : '<p class="ss-muted">' + t('noAddresses') + '</p>';
    }
    $('address-add-btn').addEventListener('click', function () {
        var form = $('address-form');
        form.hidden = false;
        var me = S.user() || {};
        form.elements.recipient.value = me.name || '';
        form.elements.label.value = 'Home';
        form.elements.recipient.focus();
    });
    $('address-cancel').addEventListener('click', function () {
        $('address-form').hidden = true;
        $('address-form').reset();
    });
    $('address-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        var form = e.target;
        try {
            await S.api('/api/addresses', {
                method: 'POST',
                body: {
                    label: form.elements.label.value.trim(),
                    recipient: form.elements.recipient.value.trim(),
                    phone: form.elements.phone.value.trim(),
                    line1: form.elements.line1.value.trim(),
                    city: form.elements.city.value.trim(),
                    zip: form.elements.zip.value.trim(),
                    country: form.elements.country.value.trim()
                }
            });
            form.hidden = true;
            form.reset();
            S.toast(t('addressSaved'));
            await loadAddresses();
        } catch (err) { S.toast(err.message, 'error'); }
    });
    $('user-returns-list').addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-cancel-return]');
        if (!btn) return;
        if (!confirm(t('returnCancel') + '?')) return;
        btn.disabled = true;
        try {
            await S.api('/api/returns/' + btn.dataset.cancelReturn + '/cancel', { method: 'POST' });
            S.toast(t('returnCancelled'));
            await loadOrders();
            await loadReturns();
        } catch (err) {
            S.toast(err.message, 'error');
            btn.disabled = false;
        }
    });

    $('user-addresses-list').addEventListener('click', async function (e) {
        var def = e.target.closest('[data-address-default]');
        var del = e.target.closest('[data-address-delete]');
        if (def) {
            try {
                await S.api('/api/addresses/' + def.dataset.addressDefault + '/default', { method: 'POST' });
                await loadAddresses();
                S.toast(t('addressSaved'));
            } catch (err) { S.toast(err.message, 'error'); }
        }
        if (del) {
            if (!confirm(t('deleteAddress') + '?')) return;
            try {
                await S.api('/api/addresses/' + del.dataset.addressDelete, { method: 'DELETE' });
                await loadAddresses();
                S.toast(t('addressDeleted'));
            } catch (err) { S.toast(err.message, 'error'); }
        }
    });
    $('export-data-btn').addEventListener('click', async function () {
        try {
            var data = await S.api('/api/account/export');
            var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            var link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'stuffsus-data.json';
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
        } catch (err) { S.toast(err.message, 'error'); }
    });
    $('delete-account-btn').addEventListener('click', async function () {
        var password = prompt(t('deleteAccountConfirm'));
        if (password === null) return;
        try {
            await S.api('/api/auth/me', { method: 'DELETE', body: { password: password } });
            S.clearSession();
            S.toast(t('accountDeleted'));
            setTimeout(function () { window.location.reload(); }, 800);
        } catch (err) { S.toast(err.message, 'error'); }
    });

    function timelineHtml(order) {
        if (!order.events || !order.events.length) return '';
        return '<div class="ss-order-timeline"><div class="ss-order-timeline__title">' + t('orderTimeline') + '</div>' +
            order.events.map(function (ev) {
                return '<div class="ss-order-timeline__item"><span class="ss-order-timeline__dot"></span><div>' +
                    '<strong>' + esc(statusLabel(ev.status)) + '</strong> <span class="ss-muted">' +
                    new Date(ev.createdAt).toLocaleString() + '</span>' +
                    (ev.note ? '<div class="ss-muted">' + esc(ev.note) + '</div>' : '') +
                    '</div></div>';
            }).join('') + '</div>';
    }
    function orderReturnsHtml(order) {
        var returns = order.returns || [];
        if (!returns.length) return '';
        return '<div class="ss-order-returns"><div class="ss-order-returns__title">' + t('myReturns') + '</div>' +
            returns.map(function (r) {
                var names = (r.items || []).map(function (i) {
                    return i.quantity + ' × ' + i.productName;
                }).join(', ');
                return '<div class="ss-order-return"><div><strong>' + esc(returnStatusLabel(r.status)) + '</strong>' +
                    ' <span class="ss-muted">' + new Date(r.createdAt).toLocaleDateString() + '</span>' +
                    '<span class="ss-muted ss-order-return__items">' + esc(names) + '</span></div>' +
                    '<div><strong>' + S.formatPrice(r.refundAmount) + '</strong>' +
                    (r.status === 'Requested' ? '<button type="button" class="btn btn--secondary ss-row-btn ss-row-btn--danger" data-cancel-return="' +
                        r.id + '">' + t('returnCancel') + '</button>' : '') + '</div></div>';
            }).join('') + '</div>';
    }
    function canRequestReturn(order) {
        if (order.status !== 'Delivered') return false;
        var active = (order.returns || []).some(function (r) {
            return r.status === 'Requested' || r.status === 'Approved' || r.status === 'Refunded';
        });
        if (active) return false;
        var delivered = (order.events || []).filter(function (ev) { return ev.status === 'Delivered'; })
            .map(function (ev) { return new Date(ev.createdAt).getTime(); })
            .filter(function (time) { return !isNaN(time); });
        if (delivered.length && Date.now() - Math.max.apply(null, delivered) > 30 * 86400000) return false;
        return true;
    }
    function showOrderDetails(id) {
        var order = state.orders.find(function (o) { return o.id === Number(id); });
        if (!order) return;
        state.currentOrderId = order.id;
        $('order-modal-title').textContent = order.number;
        var delivery = esc(order.address) + (order.city ? ', ' + esc(order.city) : '') +
            (order.zip ? ' ' + esc(order.zip) : '') + (order.country ? ', ' + esc(order.country) : '');
        $('order-modal-body').innerHTML =
            '<p class="ss-modal__subtitle">' + new Date(order.createdAt).toLocaleString() + ' · ' + esc(statusLabel(order.status)) + '</p>' +
            '<div class="ss-breakdown">' +
            '<div class="ss-breakdown__row"><span>' + t('subtotal') + '</span><span>' + S.formatPrice(order.subtotal) + '</span></div>' +
            (order.discount > 0 ? '<div class="ss-breakdown__row ss-breakdown__row--discount"><span>' + t('discount') + (order.couponCode ? ' (' + esc(order.couponCode) + ')' : '') + '</span><span>−' + S.formatPrice(order.discount) + '</span></div>' : '') +
            '<div class="ss-breakdown__row"><span>' + t('shipping') + '</span><span>' + (order.shipping > 0 ? S.formatPrice(order.shipping) : t('free')) + '</span></div>' +
            '<div class="ss-breakdown__row"><span>' + t('tax') + '</span><span>' + S.formatPrice(order.tax) + '</span></div>' +
            '<div class="ss-breakdown__row ss-breakdown__row--total"><span>' + t('total') + '</span><span>' + S.formatPrice(order.total) + '</span></div></div>' +
            '<div class="ss-order-detail-items">' + order.items.map(function (i) {
                return '<div>' + i.quantity + ' × ' + esc(i.productName) + ' — ' + S.formatPrice(i.unitPrice * i.quantity) + '</div>';
            }).join('') + '</div>' +
            (order.trackingNumber ? '<div class="ss-order-tracking"><strong>' + t('tracking') + ':</strong> ' +
                esc(order.carrier ? order.carrier + ' · ' : '') + esc(order.trackingNumber) + '</div>' : '') +
            '<div class="ss-order-delivery"><strong>' + t('deliveredTo') + '</strong><span>' + esc(order.customerName) + '</span><span>' +
            delivery + '</span>' + (order.phone ? '<span>' + esc(order.phone) + '</span>' : '') + '</div>' +
            (order.customerNote ? '<p class="ss-order-note"><strong>' + t('customerNote') + ':</strong> ' + esc(order.customerNote) + '</p>' : '') +
            orderReturnsHtml(order) +
            timelineHtml(order) +
            '<div class="ss-order-actions">' +
            (order.status === 'Pending' || order.status === 'Paid'
                ? '<button type="button" class="btn btn--secondary" data-cancel-order="' +
                  order.id + '">' + t('cancelOrder') + '</button>'
                : '') +
            (canRequestReturn(order)
                ? '<button type="button" class="btn btn--secondary" data-return-order="' +
                  order.id + '">' + t('requestReturn') + '</button>'
                : '') +
            '<button type="button" class="btn btn--secondary" data-reorder-order="' + order.id + '">' + t('reorder') + '</button>' +
            '<button type="button" class="btn btn--secondary" data-invoice-order="' + order.id + '">' + t('invoice') + '</button>' +
            '</div>';
        openModal('order-modal');
    }

    async function openInvoice(id) {
        var win = window.open('', '_blank');
        if (!win) { S.toast('Enable pop-ups to open the invoice', 'error'); return; }
        win.document.write('<p style="font-family:Arial,sans-serif;padding:24px">Loading invoice…</p>');
        try {
            var res = await fetch('/api/orders/' + id + '/invoice', {
                headers: { 'Authorization': 'Bearer ' + S.token(), 'X-Cart-Id': S.cartId() }
            });
            if (!res.ok) throw new Error('Invoice unavailable');
            var html = await res.text();
            var url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
            win.location = url;
            setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        } catch (err) {
            win.close();
            S.toast(err.message, 'error');
        }
    }

    function returnLineHtml(item) {
        return '<label class="ss-return-line">' +
            '<input type="checkbox" data-return-item="' + item.id + '" data-price="' + item.unitPrice + '" data-max="' + item.quantity + '">' +
            '<span class="ss-return-line__name">' + esc(item.productName) + '</span>' +
            '<span class="ss-muted">' + S.formatPrice(item.unitPrice) + ' × ' +
            '<input type="number" class="ss-return-qty" min="1" max="' + item.quantity + '" value="' + item.quantity + '" data-return-qty="' + item.id + '"></span>' +
            '</label>';
    }
    function openReturnModal(order) {
        $('return-modal-title').textContent = t('requestReturn') + ' · ' + order.number;
        $('return-modal-body').innerHTML =
            '<p class="ss-modal__subtitle">' + t('returnWindow') + '</p>' +
            '<div class="ss-return-items"><div class="ss-return-items__title">' + t('returnItems') + '</div>' +
            order.items.map(returnLineHtml).join('') + '</div>' +
            '<label class="adm-field adm-field--wide" style="margin-top:12px">' + t('returnReason') +
            '<textarea class="adm-textarea" id="return-reason" maxlength="1000" placeholder="' +
            esc(t('returnReasonPlaceholder')) + '"></textarea></label>' +
            '<p class="ss-return-refund">' + t('returnRefund') + ': <strong id="return-refund-total">' +
            S.formatPrice(0) + '</strong></p>';
        $('return-submit').hidden = false;
        $('return-submit').dataset.orderId = String(order.id);
        openModal('return-modal');
    }
    function updateReturnTotal() {
        var total = 0;
        document.querySelectorAll('[data-return-item]').forEach(function (box) {
            if (!box.checked) return;
            var qty = document.querySelector('[data-return-qty="' + box.dataset.returnItem + '"]');
            var quantity = Math.min(Number(box.dataset.max), Math.max(1, Number(qty ? qty.value : 1) || 1));
            total += Number(box.dataset.price) * quantity;
        });
        var out = $('return-refund-total');
        if (out) out.textContent = S.formatPrice(total);
    }
    $('return-modal-body').addEventListener('change', updateReturnTotal);
    $('return-modal-body').addEventListener('input', updateReturnTotal);
    $('return-submit').addEventListener('click', async function () {
        var btn = this;
        var orderId = btn.dataset.orderId;
        var items = [];
        document.querySelectorAll('[data-return-item]').forEach(function (box) {
            if (!box.checked) return;
            var qty = document.querySelector('[data-return-qty="' + box.dataset.returnItem + '"]');
            var quantity = Math.min(Number(box.dataset.max), Math.max(1, Number(qty ? qty.value : 1) || 1));
            items.push({ orderItemId: Number(box.dataset.returnItem), quantity: quantity });
        });
        if (!items.length) { S.toast(t('returnItems'), 'error'); return; }
        var reason = ($('return-reason').value || '').trim();
        if (reason.length < 5) { S.toast(t('returnReason'), 'error'); return; }
        btn.disabled = true;
        try {
            await S.api('/api/orders/' + orderId + '/returns', {
                method: 'POST', body: { reason: reason, items: items }
            });
            closeModal('return-modal');
            closeModal('order-modal');
            S.toast(t('returnDone'));
            await loadOrders();
            await loadReturns();
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });

    $('order-modal-body').addEventListener('click', async function (e) {
        var cancel = e.target.closest('[data-cancel-order]');
        var reorder = e.target.closest('[data-reorder-order]');
        var invoice = e.target.closest('[data-invoice-order]');
        var returnBtn = e.target.closest('[data-return-order]');
        var cancelReturn = e.target.closest('[data-cancel-return]');
        if (invoice) { openInvoice(invoice.dataset.invoiceOrder); return; }
        if (returnBtn) {
            var order = state.orders.find(function (o) { return o.id === Number(returnBtn.dataset.returnOrder); });
            if (order) openReturnModal(order);
            return;
        }
        if (cancelReturn) {
            if (!confirm(t('returnCancel') + '?')) return;
            try {
                await S.api('/api/returns/' + cancelReturn.dataset.cancelReturn + '/cancel', { method: 'POST' });
                S.toast(t('returnCancelled'));
                await loadOrders();
                await loadReturns();
                var found = state.orders.find(function (o) { return o.id === state.currentOrderId; });
                if (found) showOrderDetails(found.id);
            } catch (err) { S.toast(err.message, 'error'); }
            return;
        }
        if (reorder) {
            reorder.disabled = true;
            try {
                var result = await S.api('/api/orders/' + reorder.dataset.reorderOrder + '/reorder', { method: 'POST' });
                setCart(result.cart);
                S.toast(t('reorderDone') + (result.skipped > 0 ? ' · ' + t('reorderSkipped') : ''));
                closeModal('order-modal');
                openCart();
            } catch (err) {
                S.toast(err.message, 'error');
                reorder.disabled = false;
            }
            return;
        }
        if (!cancel) return;
        if (!confirm(t('cancelConfirm'))) return;
        cancel.disabled = true;
        try {
            await S.api('/api/orders/' + cancel.dataset.cancelOrder + '/cancel', { method: 'POST' });
            S.toast(t('orderCancelled'));
            closeModal('order-modal');
            loadOrders();
        } catch (err) {
            S.toast(err.message, 'error');
            cancel.disabled = false;
        }
    });

    function updateStats() {
        $('stat-viewed').textContent = state.viewed;
        $('stat-cart').textContent = $('cart-badge').textContent;
        $('stat-spent').textContent = $('cart-total').textContent;
    }

    // ── Preferences ────────────────────────────────────────────────────────
    function updateThemeUI() {
        var dark = S.theme() === 'dark';
        $('theme-toggle').classList.toggle('user-panel__toggle--on', dark);
        $('theme-label').textContent = dark ? t('lightMode') : t('darkMode');
        $('theme-icon').innerHTML = dark ? SUN : MOON;
    }
    $('theme-row').addEventListener('click', function () {
        var dark = S.theme() !== 'dark';
        S.applyTheme(dark);
        S.setTheme(dark ? 'dark' : 'light');
        updateThemeUI();
    });

    function applyLang() {
        var code = S.lang();
        document.documentElement.lang = code;
        document.querySelectorAll('[data-i18n]').forEach(function (el) {
            var value = t(el.dataset.i18n);
            if (value) el.textContent = value;
        });
        document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
            var value = t(el.dataset.i18nPlaceholder);
            if (value) el.placeholder = value;
        });
        document.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
            var value = t(el.dataset.i18nAria);
            if (value) el.setAttribute('aria-label', value);
        });
        // Cards are rendered dynamically, so update their action labels too.
        document.querySelectorAll('.card__add-btn').forEach(function (b) { b.textContent = t('add'); });
        document.querySelectorAll('.card__buy-btn').forEach(function (b) { b.textContent = t('buy'); });
        if ($('pd-add')) $('pd-add').textContent = t('add');
        if ($('pd-buy')) $('pd-buy').textContent = t('buy');
        $('lang-display').textContent = LANG_NAMES[code] || 'English';
        highlightPickers();
        updateThemeUI();
        if (state.reviewData) renderReviewSection(state.reviewData);
        refreshPrices();
    }

    function togglePicker(picker, other) {
        var isOpen = picker.style.display !== 'none' && picker.style.display !== '';
        other.style.display = 'none';
        picker.style.display = isOpen ? 'none' : 'block';
    }
    $('pref-lang-card').addEventListener('click', function () { togglePicker($('lang-picker'), $('curr-picker')); });
    $('pref-curr-card').addEventListener('click', function () { togglePicker($('curr-picker'), $('lang-picker')); });
    $('lang-picker').querySelectorAll('.user-panel__picker-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            S.setLang(btn.dataset.lang);
            applyLang();
            highlightPickers();
            setTimeout(function () { $('lang-picker').style.display = 'none'; }, 180);
        });
    });
    $('curr-picker').querySelectorAll('.user-panel__picker-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            S.setCurrency(btn.dataset.curr);
            refreshPrices();
            renderCart();
            highlightPickers();
            S.toast('Moneda: ' + btn.dataset.curr);
            setTimeout(function () { $('curr-picker').style.display = 'none'; }, 180);
        });
    });
    function refreshPrices() {
        document.querySelectorAll('[data-usd]').forEach(function (el) {
            var value = S.formatPrice(el.dataset.usd);
            if (el.classList.contains('cart-item__price')) el.textContent = value + ' ' + t('each');
            else el.textContent = value;
        });
        if (state.activeProduct) $('pd-price').textContent = S.formatPrice(state.activeProduct.price);
        if ($('checkout-summary') && state.cart.items.length)
            $('checkout-summary').textContent = state.cart.count + ' items · ' + S.formatPrice(state.cart.total);
    }
    function highlightPickers() {
        $('lang-picker').querySelectorAll('.user-panel__picker-btn').forEach(function (b) {
            b.classList.toggle('user-panel__picker-btn--active', b.dataset.lang === S.lang());
        });
        $('curr-picker').querySelectorAll('.user-panel__picker-btn').forEach(function (b) {
            b.classList.toggle('user-panel__picker-btn--active', b.dataset.curr === S.currency());
        });
        var c = S.CURRENCIES[S.currency()] || S.CURRENCIES.USD;
        $('curr-display').textContent = S.currency() + ' ' + c.sym;
    }
    highlightPickers();

    $('user-logout-btn').addEventListener('click', function () {
        S.clearSession();
        window.location.replace('/login.html');
    });

    // ── Misc UI ────────────────────────────────────────────────────────────
    document.querySelectorAll('[data-target]').forEach(function (link) {
        link.addEventListener('click', function (e) {
            e.preventDefault();
            var el = document.querySelector('[data-section="' + link.dataset.target + '"]');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            $('sidebar-toggle').checked = false;
        });
    });

    var track = $('explore-products');
    function scrollAmount() {
        var item = track.querySelector('.shop__card');
        if (!item) return 260;
        return item.offsetWidth + (parseFloat(getComputedStyle(track).gap) || 24);
    }
    document.querySelector('.explore__btn--prev').addEventListener('click', function (e) {
        e.preventDefault(); track.scrollBy({ left: -scrollAmount(), behavior: 'smooth' });
    });
    document.querySelector('.explore__btn--next').addEventListener('click', function (e) {
        e.preventDefault(); track.scrollBy({ left: scrollAmount(), behavior: 'smooth' });
    });

    $('newsletter-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        var email = $('newsletter-email').value.trim();
        try {
            var res = await S.api('/api/newsletter', { method: 'POST', body: { email: email } });
            S.toast(res.message);
            $('newsletter-email').value = '';
        } catch (err) { S.toast(err.message, 'error'); }
    });
})();
