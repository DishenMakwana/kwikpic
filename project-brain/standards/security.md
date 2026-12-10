# Security Standards
- Keep all photos, embeddings, and Google OAuth tokens local (`backend/data/`).
- Parameterize every PostgreSQL query (`%s` placeholders, never f-string SQL values).
- Validate OAuth `state` tokens and sanitize user-supplied folder/account labels.
- Never commit `.env` secrets (`KWIKPIC_GOOGLE_CLIENT_SECRET`, `DATABASE_URL`).
