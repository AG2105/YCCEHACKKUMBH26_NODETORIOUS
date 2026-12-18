# YCCEHACKKUMBH26_NODETORIOUS

Phase 1 stateless mutation ingestion is available in the backend. See [ingestion setup, API examples and team handoff](docs/INGESTION.md).

```sh
cd backend
npm install
npm test
npm run benchmark:ingestion
```

POST `/api/v1/ingestion/inspect` or `/api/v1/ingestion/normalize` with multipart `file` (MAF/VCF/VCF.GZ), optional `copyNumber` CSV/TSV, and JSON `options`. No analysis or database persistence is performed.
