# Security

Please report vulnerabilities privately to **support@koajent.com**, not in a public issue.

Include what you found, how to reproduce it and what it affects. We will confirm receipt, keep you informed and credit
you if you wish once a fix is out.

Never send anyone your master key, recovery words or wallet password. Parano1d World will never ask for them.

## How we handle a report

- **Acknowledged** within 3 days, with a first assessment within 7 days.
- **Fixed** as fast as the risk needs; you are told when the fix is released and can check it in the published code.
- **Credited** on the thank-you list below, by the name or handle you choose (or not at all, if you prefer). There are
  no cash rewards.
- **Safe harbour:** research done in good faith, within this scope, without touching other people's funds or data and
  without disrupting the service, will not be pursued. Stop and tell us if you reach anyone else's data.

**In scope:** parano1dworld.com and its API, the Parano1d World web wallet, Chrome extension and Desktop Wallet, and
the source in this organisation's public repositories. **Out of scope:** third-party sites (including Noidium and
exchanges), the Parano1d blockchain protocol itself, social engineering, denial of service and volume testing.

The same contact is published at https://parano1dworld.com/.well-known/security.txt.

## Thank you

People who reported security issues responsibly will be listed here.

## Local mining dashboard

The website and the Desktop Wallet link to the mining dashboard that runs on the miner's own computer. Its address is
defined once, in `deploy/js/core/local-ports.js` (website) and `desktop/local-ports.js` (Desktop Wallet), together with
the official Parano1d node's standard ports. The dashboard listens on that computer only (loopback), so nothing on the
internet or the local network can reach it, and it needs the access code kept in that computer's user account. Phones
never use this address: they reach a mining computer through parano1dworld.com with commands signed by the phone's own
key, and only after the owner turns on "Allow control from a phone" on that computer (off by default).
