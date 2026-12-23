import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyYoutubePlayability,
  gatherYoutubeContext,
  youtubeCaptions,
  parseInnertubePlayerContext,
  parseStructuredDescriptionFromNext,
  shouldSkipYoutubeSecondaryFetches,
} from './youtubeContext';

describe('classifyYoutubePlayability', () => {
  it('does not block when public metadata exists', () => {
    assert.equal(classifyYoutubePlayability('UNPLAYABLE', true), undefined);
    assert.equal(classifyYoutubePlayability('LOGIN_REQUIRED', true), undefined);
  });

  it('classifies private/login as restricted without public metadata', () => {
    const r = classifyYoutubePlayability('LOGIN_REQUIRED', false);
    assert.equal(r?.availability, 'restricted');
    assert.equal(r?.code, 'SOURCE_RESTRICTED');
  });

  it('classifies unplayable as unavailable without public metadata', () => {
    const r = classifyYoutubePlayability('UNPLAYABLE', false);
    assert.equal(r?.availability, 'unavailable');
    assert.equal(r?.code, 'SOURCE_UNAVAILABLE');
  });

  it('does not block unknown/OK playability (empty captions still ingest)', () => {
    assert.equal(classifyYoutubePlayability('OK', false), undefined);
    assert.equal(classifyYoutubePlayability(null, false), undefined);
  });
});

describe('parseInnertubePlayerContext', () => {
  it('reads shortDescription and normalized metadata from videoDetails', () => {
    const parsed = parseInnertubePlayerContext({
      playabilityStatus: { status: 'UNPLAYABLE' },
      videoDetails: {
        title: 'iPhone 17 Pro Review',
        author: 'Tech Channel',
        channelId: 'UC1234567890123456789012',
        shortDescription: '  Full iPhone 17 Pro description.  ',
        thumbnail: {
          thumbnails: [
            { url: 'https://img.example/small.jpg', width: 120 },
            { url: 'https://img.example/large.jpg', width: 1280 },
          ],
        },
      },
      microformat: {
        playerMicroformatRenderer: {
          description: { simpleText: 'Microformat fallback' },
        },
      },
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [{ baseUrl: 'https://captions.example/track' }],
        },
      },
    });

    assert.equal(parsed.title, 'iPhone 17 Pro Review');
    assert.equal(parsed.authorName, 'Tech Channel');
    assert.equal(parsed.providerCreatorId, 'UC1234567890123456789012');
    assert.equal(parsed.description, 'Full iPhone 17 Pro description.');
    assert.equal(parsed.descriptionSource, 'innertube_video_details');
    assert.equal(parsed.thumbnailUrl, 'https://img.example/large.jpg');
    assert.equal(parsed.captionTracks.length, 1);
    assert.equal(parsed.playabilityStatus, 'UNPLAYABLE');
  });

  it('falls back to microformat description and degrades to empty safely', () => {
    const fallback = parseInnertubePlayerContext({
      microformat: {
        playerMicroformatRenderer: {
          description: { runs: [{ text: 'iPhone ' }, { text: 'description' }] },
        },
      },
    });
    const empty = parseInnertubePlayerContext(null);

    assert.equal(fallback.description, 'iPhone description');
    assert.equal(fallback.descriptionSource, 'innertube_microformat');
    assert.equal(empty.description, '');
    assert.equal(empty.descriptionSource, 'none');
    assert.equal(empty.playabilityStatus, null);
  });
});

describe('parseStructuredDescriptionFromNext', () => {
  it('reads attributed description from structured engagement panel', () => {
    const parsed = parseStructuredDescriptionFromNext({
      engagementPanels: [
        {
          engagementPanelSectionListRenderer: {
            panelIdentifier: 'engagement-panel-structured-description',
            content: {
              structuredDescriptionContentRenderer: {
                items: [
                  {
                    expandableVideoDescriptionBodyRenderer: {
                      attributedDescriptionBodyText: {
                        content: 'Buy on Amazon https://example.com/p/1',
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      ],
    });
    assert.equal(parsed.description, 'Buy on Amazon https://example.com/p/1');
    assert.equal(parsed.emptyConfirmed, false);
  });

  it('confirms explicitly empty creator descriptions', () => {
    const parsed = parseStructuredDescriptionFromNext({
      engagementPanels: [
        {
          engagementPanelSectionListRenderer: {
            panelIdentifier: 'engagement-panel-structured-description',
            content: {
              structuredDescriptionContentRenderer: {
                items: [
                  {
                    expandableVideoDescriptionBodyRenderer: {
                      descriptionPlaceholder: {
                        content: 'No description has been added to this video.',
                      },
                      colorSampledDescriptionBodyText: { content: '' },
                    },
                  },
                ],
              },
            },
          },
        },
      ],
    });
    assert.equal(parsed.description, '');
    assert.equal(parsed.emptyConfirmed, true);
  });
});

describe('shouldSkipYoutubeSecondaryFetches', () => {
  it('skips timedtext/next when UNPLAYABLE and there are no caption tracks', () => {
    assert.equal(
      shouldSkipYoutubeSecondaryFetches({
        playabilityStatus: 'UNPLAYABLE',
        captionTrackCount: 0,
      }),
      true,
    );
  });

  it('keeps caption/description fallbacks for playable videos', () => {
    assert.equal(
      shouldSkipYoutubeSecondaryFetches({
        playabilityStatus: 'OK',
        captionTrackCount: 0,
      }),
      false,
    );
    assert.equal(
      shouldSkipYoutubeSecondaryFetches({
        playabilityStatus: 'UNPLAYABLE',
        captionTrackCount: 1,
      }),
      false,
    );
  });
});

describe('gatherYoutubeContext fast-fail', () => {
  it('does not call next or timedtext after UNPLAYABLE player with no captions', async () => {
    const urls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('oembed')) {
        return new Response(
          JSON.stringify({ title: 'Gone', author_name: 'x', thumbnail_url: 'https://img' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/player')) {
        return new Response(
          JSON.stringify({ playabilityStatus: { status: 'UNPLAYABLE' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`unexpected YouTube fetch ${url}`);
    }) as typeof fetch;
    try {
      const pack = await gatherYoutubeContext('abc123xyz00', {
        ingestId: 'ing-1',
        traceId: 'tr-1',
      });
      assert.equal(pack.playabilityStatus, 'UNPLAYABLE');
      assert.equal(pack.transcript, '');
      assert.equal(
        urls.some((u) => u.includes('/next') || u.includes('timedtext')),
        false,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

it('recovers a non-English ASR track after empty manual captions and preserves cue timing', async () => {
  const saved = globalThis.fetch;
  const urls: URL[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    urls.push(url);
    return new Response(url.searchParams.has('type') ? '<track lang_code="hi" kind="asr"/>'
      : url.searchParams.get('lang') === 'hi' ? JSON.stringify({events:[{tStartMs:2400,segs:[{utf8:'नीला'}]}]}) : '');
  };
  try {
    for (const tracks of [[], [{baseUrl:'https://www.youtube.com/api/timedtext?lang=en&fmt=srv3'},
      {baseUrl:'https://www.youtube.com/api/timedtext?lang=hi',kind:'asr',languageCode:'hi'}]]) {
      const result = await youtubeCaptions('fixture', tracks);
      assert.equal(result?.source.language,'hi');
      assert.equal(result?.source.kind,'automatic');
      assert.deepEqual(result?.cues,[{startMs:2400,text:'नीला'}]);
    }
    assert.equal(urls.length,5);
    assert.equal(urls[3].searchParams.get('fmt'),'json3');
  } finally { globalThis.fetch=saved; }
});
