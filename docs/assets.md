# Product image assets and prompt set

Generation mode: built-in image_gen, one separate generation per product. No external product dataset was imported. These are original AI-generated sample catalog visuals for the fictional Gift Studio business. As requested, no illustrative label is displayed in the storefront or seller catalog. Asset provenance stays in this document.

Final assets: public/assets/products/{product-id}.png, 13 files. These local assets need no external image host or API credentials at runtime. Catalog metadata supplies descriptive alt text and the image URL; loading is lazy and the image aspect ratio is reserved to avoid layout shifts. Originals are PNGs; optimize/compress derivatives before a bandwidth-sensitive deployment.

## Shared prompt for twelve assets

Use case: product-mockup. Asset: one square photorealistic ecommerce catalog product photograph for a fictional gift shop. Subject: SUBJECT. Show the complete product centered, all edges visible, with generous negative space, a gently elevated three-quarter camera angle. Matte warm ivory seamless studio backdrop and tabletop, soft diffused window light upper left, subtle natural shadow, realistic materials and premium yet believable local shop presentation. Palette cream, sage and blush with natural product colors. No people, hands, text, writing, logos, brands, watermark or collage. This is a product photo, never a website screenshot.

Substitute SUBJECT from the corresponding row below. transparent_background=false for all assets.

| Asset | Subject used |
| --- | --- |
| custom-birthday-cake.png | a bespoke tall two-tier birthday cake with pastel sage buttercream, delicate hand-piped flowers and a tasteful abstract decorative topper with no letters |
| birthday-hamper.png | a birthday gift hamper: a small kraft tray with wrapped chocolates, a miniature plush teddy, a small candle and tasteful sage ribbon, no cake |
| chocolate-box.png | an open premium kraft gift box containing twelve assorted dark and milk chocolate pralines neatly arranged |
| flower-bouquet.png | a fresh bouquet of pink roses, white lisianthus and eucalyptus wrapped in natural kraft paper with cream ribbon |
| custom-mug.png | a white ceramic coffee mug with a small sage-green hand-drawn botanical motif, personalized gift style, no letters or writing |
| gift-basket.png | a woven wicker gift basket with assorted biscuits in plain packaging, wrapped chocolates and a tea tin, tied with a sage ribbon |
| teddy-bear.png | one small soft caramel-brown plush teddy bear sitting upright with a cream ribbon |
| cookie-box.png | an open cream bakery box of eight freshly baked chocolate-chip cookies with realistic golden crumb |
| scented-candle.png | one unlit scented candle in a frosted cream glass jar, its simple wooden lid resting beside it, no label |
| premium-hamper.png | a luxurious dark forest-green rigid gift box with elegant gold ribbon and neatly arranged plain gourmet chocolate boxes, a candle and a small unbranded tea canister |
| eid-hamper.png | a tasteful Eid gift hamper in a woven basket with a clear box of dates, plain wrapped sweets and a decorative crescent ornament, no lettering |
| greeting-card.png | an upright cream greeting card with a delicate sage-green botanical illustration and a plain matching envelope laid beside it, no words |

## Ready-made cake prompt

Asset: birthday-cake.png. transparent_background=false.

Use case: product-mockup. Create ONE square photorealistic ecommerce catalog product photograph for a fictional gift shop. Subject: a simple ready-made small round vanilla birthday cake with clean ivory buttercream, modest piped rosettes and three plain pastel candles, no writing. A complete cake on a simple pale ceramic platter. Product centered with all edges visible, plenty of negative space, gently elevated three-quarter camera angle. Matte warm ivory seamless studio backdrop and tabletop, soft diffused window light from upper left, subtle natural shadow, premium but believable local bakery product, realistic frosting texture. Palette cream, soft sage and blush. No people, hands, brands, labels, text, watermark, packaging claims or collage. Asset for a product card, not a website screenshot.
