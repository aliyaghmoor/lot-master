# Mr. Motor Lot Master

Search page for the sales team: every car on mrmotor.com with its Carfax summary
(clean or not, damage records and amounts, owners, registration, recalls).

- `index.html` is the app. `cars.js` is the data it shows.
- `scripts/update.py` re-reads mrmotor.com and any new Carfax PDFs and rewrites `cars.js`.
- `.github/workflows/update.yml` runs that every 2 hours and commits the result.
  GitHub Pages serves the repository, so the page updates itself.

Run an update by hand: Actions tab, "Update lot data", "Run workflow".
