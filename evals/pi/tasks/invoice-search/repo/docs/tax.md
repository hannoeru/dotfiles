# Tax

Each invoice is taxed by the customer's country. Rates are in `src/tax/rates.js`. Country codes are ISO 3166-1 alpha-2; customer records can also use alpha-3 codes or common names, which `normalizeCountry` maps.
