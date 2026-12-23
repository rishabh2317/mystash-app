import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { CARD_NAME_PROPS } from './productCardLayout';
import { COLLECTION_PRODUCT_COPY } from '@/src/ui/collectionProductActions';
import { COLLECTION_SECTION_COPY } from '@/src/ui/collectionSections';

const ROOT = process.cwd();

describe('collection product card actions', () => {
  it('uses one-line names on raised product, place and Find result cards', () => {
    assert.deepEqual(CARD_NAME_PROPS, { numberOfLines: 1, ellipsizeMode: 'tail' });
    for (const file of ['commerce/ProductCard', 'commerce/PrivateProductFindings', 'place/PlaceCard', 'find/FindDetailView', 'commerce/StashCategoryCard']) {
      const src = readFileSync(join(ROOT, 'components', file + '.tsx'), 'utf8');
      assert.ok(src.includes('{...CARD_NAME_PROPS}'), file);
      assert.ok(src.includes('raisedCardChrome(tokens)'), file);
    }
  });

  it('ProductCard supports AI Review and merchant shortcut props', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    assert.match(src, /onAiReview\?:/);
    assert.match(src, /onMerchantShortcut\?:/);
    assert.match(src, /COLLECTION_PRODUCT_COPY\.aiReview/);
    assert.match(src, /open-outline/);
    assert.match(src, /showBuy = .*!showAiReview/);
  });

  it('CollectionScreen opens Product Page and uses PublicCollectionTile for creator posts', () => {
    const src = readFileSync(join(ROOT, 'components/collection/CollectionScreen.tsx'), 'utf8');
    assert.doesNotMatch(src, /ProductAiReviewCard/);
    assert.doesNotMatch(src, /AiReviewSheet/);
    assert.doesNotMatch(src, /ProductDetailsSheet/);
    assert.doesNotMatch(src, /onAiReview/);
    assert.match(src, /productPagePath/);
    assert.match(src, /fetchProductOffers/);
    assert.match(src, /openProductShopping/);
    assert.match(src, /loadCollectionRelatedProducts/);
    assert.match(src, /listCreatorCollections/);
    assert.match(src, /COLLECTION_PRODUCT_COPY\.relatedProducts/);
    assert.match(src, /COLLECTION_PRODUCT_COPY\.moreFromCreator/);
    assert.match(src, /collectionTilePressPath/);
    assert.match(src, /variant="collection"/);
    assert.match(src, /variant="related"/);
    assert.match(src, /PublicCollectionTile/);
    assert.doesNotMatch(src, /variant="creatorRail"/);
    assert.match(src, /softCanvasGradient/);
  });

  it('collection ProductCard shows buying-option rows + corner icon Stash', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    const start = src.indexOf("variant === 'collection'");
    const end = src.indexOf("variant === 'publicProfile'", start);
    const collection = src.slice(start, end === -1 ? undefined : end);
    assert.match(collection, /raisedCardChrome\(tokens\)/);
    assert.match(collection, /typeStyle\(tokens, 'cardTitle'\)/);
    assert.doesNotMatch(collection, /viewMoreMerchants|COLLECTION_MERCHANT_PREVIEW_LIMIT/);
    assert.match(collection, /visibleMerchants.map/);
    assert.match(collection, /offerMerchant/);
    assert.match(collection, /offerPrice/);
    assert.match(collection, /priceLabel/);
    assert.match(collection, /variant="icon"/);
    assert.match(collection, /collectionStash/);
    assert.doesNotMatch(collection, /viewProductDetails/);
    assert.doesNotMatch(collection, /variant="quiet"/);
    assert.doesNotMatch(collection, /tilePrice/);
    assert.doesNotMatch(collection, /TrustStrip/);
    assert.doesNotMatch(collection, /VerificationBadge/);
  });

  it('Collection media has no play\/mute overlay chrome', () => {
    const media = readFileSync(
      join(ROOT, 'components/collection/CollectionMediaReference.tsx'),
      'utf8',
    );
    assert.doesNotMatch(media, /Pause reel/);
    assert.doesNotMatch(media, /Play reel/);
    assert.doesNotMatch(media, /togglePlayback/);
    assert.doesNotMatch(media, /toggleMute/);
    assert.doesNotMatch(media, /chromeFooter/);
  });

  it('related cards truncate names and use the shared action footer', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    const start = src.indexOf("variant === 'related'");
    const end = src.indexOf('\n  return (', start);
    const related = src.slice(start, end === -1 ? undefined : end);
    assert.match(related, /numberOfLines=\{1\}/);
    assert.match(related, /'gridCardTitle'\)\} \{\.\.\.CARD_NAME_PROPS\}/);
    assert.match(related, /<CardActionButton footer /);
    assert.match(related, /gridCardLayout\(tokens, compactRail\)/);
  });

  it('collection ProductCard uses shared typeStyle and single-line titles', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    const start = src.indexOf("variant === 'collection'");
    const end = src.indexOf("variant === 'publicProfile'", start);
    const collection = src.slice(start, end === -1 ? undefined : end);
    assert.match(collection, /raisedCardChrome\(tokens\)/);
    assert.match(collection, /typeStyle\(tokens, 'cardTitle'\)/);
    assert.match(collection, /CARD_NAME_PROPS/);
    assert.doesNotMatch(collection, /TrustStrip/);
    assert.doesNotMatch(collection, /VerificationBadge/);
    assert.doesNotMatch(collection, /extraBold/);
  });

  it('related ProductCard uses shared raised card chrome', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    const start = src.indexOf("variant === 'related'");
    const end = src.indexOf('\n  return (', start);
    const related = src.slice(start, end === -1 ? undefined : end);
    assert.match(related, /raisedCardChrome\(tokens\)/);
    assert.doesNotMatch(related, /backgroundColor:\s*tokens\.color\.surface(?!\w)/);
  });

  it('AiReviewSheet fetches summaries without inventing content client-side', () => {
    const sheet = readFileSync(join(ROOT, 'components/commerce/AiReviewSheet.tsx'), 'utf8');
    const api = readFileSync(join(ROOT, 'src/services/productAiReviewApi.ts'), 'utf8');
    assert.match(sheet, /fetchProductAiReview/);
    assert.match(sheet, /COLLECTION_SECTION_COPY\.aiReviewUnavailable/);
    assert.match(COLLECTION_SECTION_COPY.aiReviewUnavailable, /not available for this product yet/);
    assert.doesNotMatch(api, /pros\.push|cons\.push/);
    assert.equal(COLLECTION_PRODUCT_COPY.aiReview, 'AI Review');
  });

  it('publicProfile ProductCard stays media-first immersive', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    const start = src.indexOf("if (variant === 'publicProfile')");
    const end = src.indexOf("if (variant === 'mini')", start);
    const publicProfile = src.slice(start, end === -1 ? undefined : end);
    assert.match(publicProfile, /IMMERSIVE_TOKENS\.stage/);
    assert.doesNotMatch(publicProfile, /outlineCardChrome/);
  });

  it('keeps the Watch mini card transparent with a light outline and title over video', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    const start = src.indexOf("if (variant === 'mini')");
    const end = src.indexOf("if (variant === 'related')", start);
    const mini = src.slice(start, end === -1 ? undefined : end);
    assert.doesNotMatch(mini, /raisedCardChrome|boxShadow|elevation/);
    assert.match(mini, /backgroundColor: 'transparent'/);
    assert.match(mini, /borderColor: tokens\.immersive\.ring/);
    assert.match(mini, /color: tokens\.immersive\.text/);
    assert.match(mini, /typeStyle\(tokens, 'cardTitle'\)/);
    assert.match(mini, /CARD_NAME_PROPS/);
    assert.match(mini, /variant="icon"/);
    assert.doesNotMatch(mini, /tileMeta/);
    assert.doesNotMatch(mini, /priceLabel/);
  });

  it('Collection YouTube embed loops and can play/pause without Home changing', () => {
    const yt = readFileSync(join(ROOT, 'src/utils/youtubeWebViewEmbed.ts'), 'utf8');
    const media = readFileSync(
      join(ROOT, 'components/collection/CollectionMediaReference.tsx'),
      'utf8',
    );
    assert.match(yt, /__mystashSetPlaying/);
    assert.match(yt, /options\.loop/);
    assert.match(media, /loop: true/);
    assert.match(media, /COLLECTION_YOUTUBE_CROP_SCALE/);
    assert.match(media, /preview: true/);
    assert.match(media, /INSTAGRAM_PREVIEW_SCRIPT/);
    assert.match(media, /pointerEvents="none"/);
    assert.doesNotMatch(media, /buildInstagramEmbedHtml/);
  });

  it('Add to Bag stays pressable after a successful add so it can remove', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/AddToCartButton.tsx'), 'utf8');
    assert.doesNotMatch(src, /if \(pending \|\| added\) return/);
    assert.doesNotMatch(src, /disabled=\{pending \|\| added\}/);
    assert.match(src, /outcome === 'removed'/);
  });

  it('shows a red outline trash icon when the product is already in Stash', () => {
    const src = readFileSync(join(ROOT, 'components/commerce/AddToCartButton.tsx'), 'utf8');
    assert.match(src, /trash-outline/);
    assert.match(src, /bag-add-outline/);
    assert.match(src, /tokens\.immersive\.icon/);
    assert.match(src, /tokens\.immersive\.controlStrong/);
    assert.match(src, /Remove \$\{product\.title\} from your Stash\?/);
    assert.match(src, /Alert\.alert\(BAG_COPY\.removeFromBag/);
    assert.doesNotMatch(src, /bag-check/);
    assert.doesNotMatch(src, /#FF3B30/);
  });

  it('never renders the AI Review API message for the unavailable state', () => {
    for (const file of [
      'components/commerce/AiReviewSheet.tsx',
      'components/commerce/ProductAiReviewCard.tsx',
    ]) {
      const src = readFileSync(join(ROOT, file), 'utf8');
      assert.doesNotMatch(
        src,
        /status === 'unavailable'\s*\n?\s*\?\s*result\.message/,
        `${file} must not surface the unavailable message`,
      );
    }
  });

  it('keeps Collection hero on shared typeStyle, not display sizes', () => {
    const hero = readFileSync(join(ROOT, 'components/collection/CollectionHero.tsx'), 'utf8');
    const credit = readFileSync(join(ROOT, 'components/collection/CollectionCuratorCredit.tsx'), 'utf8');
    const header = readFileSync(join(ROOT, 'components/collection/CollectionPageHeader.tsx'), 'utf8');
    const screen = readFileSync(join(ROOT, 'components/collection/CollectionScreen.tsx'), 'utf8');
    const feed = readFileSync(join(ROOT, 'components/feed/FeedCreatorBlock.tsx'), 'utf8');
    assert.match(hero, /typeStyle\(tokens, 'identityTitle'\)/);
    assert.doesNotMatch(hero, /FollowControl/);
    assert.doesNotMatch(hero, /fontSize: tokens\.fontSize\.display/);
    assert.match(credit, /COLLECTION_SECTION_COPY\.curatedBy/);
    assert.match(credit, /FollowControl/);
    assert.match(credit, /emphasis="brand"/);
    assert.match(credit, /slim/);
    assert.doesNotMatch(credit, /size="compact"/);
    assert.match(credit, /lineHeight\.caption/);
    assert.match(credit, /lineHeight\.body/);
    assert.doesNotMatch(credit, /lineHeight\.micro/);
    assert.doesNotMatch(credit, /displayName/);
    assert.match(header, /share=\{/);
    assert.match(header, /title = 'Shop'/);
    assert.doesNotMatch(header, /OverflowMenu/);
    assert.match(screen, /CollectionCuratorCredit/);
    assert.match(screen, /title="Shop"/);
    assert.match(screen, /useContext\(BottomTabBarHeightContext\) \?\? 0/);
    assert.doesNotMatch(screen, /overflowItems/);
    assert.doesNotMatch(screen, /View Bag/);
    assert.match(feed, /fontSize: tokens\.fontSize\.caption/);
    assert.match(feed, /fontFamily: tokens\.fontFamily\.medium/);
    assert.match(feed, /view more/);
    assert.match(feed, /numberOfLines=\{1\}/);
    assert.match(feed, /ContentPlayChip/);
    assert.match(feed, /moreFromCreator \?/);
  });
});

describe('multi-product collections', () => {
  it('uses compact shopping only for multiple products and preserves the detailed rows for one', () => {
    const screen = readFileSync(join(ROOT, 'components/collection/CollectionScreen.tsx'), 'utf8');
    const card = readFileSync(join(ROOT, 'components/commerce/ProductCard.tsx'), 'utf8');
    assert.match(screen, /compactProducts = products.length > 1/);
    assert.match(screen, /compactCollection=\{compactProducts\}/);
    assert.match(card, /!compactCollection && visibleMerchants.length > 0/);
    assert.match(card, /<MerchantBadges compact/);
    assert.match(card, /Shop \$\{product.title\}/);
  });

  it('shares the merchant chooser, preserves collection attribution and reuses loaded offers', () => {
    const screen = readFileSync(join(ROOT, 'components/collection/CollectionScreen.tsx'), 'utf8');
    const sheet = readFileSync(join(ROOT, 'components/commerce/CatalogShoppingSheet.tsx'), 'utf8');
    assert.match(screen, /<CatalogShoppingSheet/);
    assert.match(screen, /loadCollectionPreviews\(ids, fetchProductOffers/);
    assert.match(sheet, /fetchProductOffers\(shopId\)/);
    assert.match(sheet, /peekProductOffers/);
    assert.match(screen, /collectionId=\{collection.collectionId\}/);
    assert.match(screen, /creatorId=\{collection.creator.id\}/);
    assert.match(sheet, /<ShoppingOptionsSheet/);
    assert.match(sheet, /opening.current/);
    assert.match(sheet, /token === generation.current/);
  });
});
