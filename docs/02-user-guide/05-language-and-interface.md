# 2.5 Language and user interface

[Contents](../README.md) · [Previous: Feedback](04-feedback.md) · [Next: Architecture](../03-technical-reference/01-architecture.md)

## Language status

Trace Flow supports two languages:

- `fa`: the default language; RTL and intended for everyday Persian use;
- `en`: English and LTR.

The text source of truth is `frontend/i18n.js`. Static text in `index.html` is translated with `translateText`, and dynamic sections must also use that function or locale formatters.

## Changing the language

Click the language button in the top bar. The application writes `trace-flow-locale` to localStorage and reloads the page. The language remains selected after the reload.

## Main views

- **Live flow:** batch cards in device lanes;
- **Batches:** two views, `Batch matrix` for stage-by-stage work and `Overview` for a summary of all devices;
- **Devices:** the device list and access to `Manage workflows`;
- **Users:** managers only; account management and the scorecard;
- **Feedback:** available to signed-in users.

## Text direction notes

User-entered values such as URLs, paths, and device names may use Latin characters. Do not build these values into the same combined string as Persian text; the frontend code uses separate spans and an independent `dir` for address and title so bidi does not reorder the value.

Displayed dates must use locale formatters. API data remains ISO 8601, and identifiers remain English numerals; translation is presentation-only and must not change identifiers or source data.

## Testing note

Some old browser smoke scripts search for certain locators using fixed English text. If the default language has changed, their failure may be a test-to-locale mismatch rather than a runtime error. New tests should select the locale explicitly and evaluate the DOM in that language.