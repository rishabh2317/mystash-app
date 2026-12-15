# Mystash launch legal copy

The website’s six existing legal routes now contain prepublication copy for Mystash Technologies Pvt Ltd. The pages retain their draft banner and `noindex` while company details and release behavior are being verified. Review the [launch audit](MYSTASH_LEGAL_LAUNCH_AUDIT.md) and [in-app and store copy](MYSTASH_LEGAL_APP_COPY.md) before publication.

- [Privacy Policy](../public/home/legal/privacy.html) at `/privacy`
- [Terms of Service](../public/home/legal/terms.html) at `/terms`
- [Cookie Policy](../public/home/legal/cookies.html) at `/cookies`
- [Account & Data Deletion](../public/home/legal/account-deletion.html) at `/account-deletion`
- [Contact & Support](../public/home/legal/contact.html) at `/contact`
- [Content, Copyright & Child Safety](../public/home/legal/content-policy.html) at `/content-policy`

## Publication checklist

1. Replace all `[[FIELD_NAME]]` entries using approved corporate details and verified production behavior. Use the company name from the certificate of incorporation for statutory disclosures if the registered spelling differs. Add the company disclosure from the app copy to the landing page. Test each mailbox and its escalation route.
2. Match the policies against the exact iOS, Android and public web builds. Replace remaining privacy and Terms placeholders in app Settings and provide accessible links at onboarding and before first posting. Show the current Terms and Content Policy at acceptance and retain the accepted version and timestamp. Keep data permissions separate.
3. Verify account deletion from the app and from the public web page, public item/profile reporting and account blocking, creator credit by source and curator, media playback restrictions, consent before third-party AI transfers, and public report routing.
4. Remove the prepublication labels after approval. Consider removing the indexing directive and adding final routes to the sitemap. Verify all legal URLs over HTTPS without authentication, including the globally reachable Privacy Policy and deletion page.
5. Set the final storefront territories and age settings. Enter the live privacy, support and deletion links in the appropriate console fields. Match store disclosures and reviewer notes to the submitted builds.

Run `npm run homepage:preview` for local review. Routes are registered in `backend/src/public-stash/web.ts` and `scripts/preview-homepage.cjs`. The decisions and feature changes in the audit should be implemented and verified before these drafts are declared effective.
