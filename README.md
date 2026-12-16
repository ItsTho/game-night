# Game Night

Online Teen Patti for two to eight players, with fictional balances. Create a room, copy its invite, and share it with friends. Each browser stays seated in its tab. The online dealer uses a fair server-side shuffle. The bundled local table and blackjack are available under Local games & Blackjack.

## Preview

Run `npm start` from this folder and open http://127.0.0.1:4173. The preview uses memory storage and resets when the server stops. Run `npm test` for the two-session integration test.

## Deploy to Vercel

1. Unzip the project and import its folder as a Vercel project, using the Other framework preset. This folder is the project root. No build command is needed.
2. Connect a Redis database via the Upstash integration in the Vercel Marketplace.
3. Check that the project has KV_REST_API_URL and KV_REST_API_TOKEN. The equivalent UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN variables also work. Keep these server-side.
4. Deploy or redeploy after linking storage, then create a room on the deployed URL.

Rooms expire after 24 hours without a game action. Live seats refresh roughly every two seconds. A browser tab uses its seat token to access its own hand. The host deals and starts showdown once all active players have called or folded. If there is one active seat left, it wins immediately.



## Admin console

The admin page is at /admin.html. In the Vercel project, set GAME_NIGHT_ADMIN_PASSWORD as a sensitive production environment variable. Use a unique password of at least 20 characters and redeploy. The dashboard uses a secure four-hour session cookie. It shows room activity, seats, balances, and public results. It can post help, trigger table effects, pause play, and close a room. Private hands and seat tokens are excluded from the dashboard.

## Player accounts

Use /account.html to register or sign in. Signed-in online Teen Patti and roulette use the same fictional wallet. Guest and same-device play use separate balances. Statements retain the most recent 200 entries. The admin dashboard can add or remove chips by username. Room and wallet changes that move chips are committed atomically.

