# Mentor QR Code Generator

## What the QR Code Contains

Each QR code encodes **only** the public registration landing URL for a single mentor:

```text
<base-url>/register?mentor=<mentor_user_id>
```

No secrets, passwords, personal data, or signed tokens are stored inside the QR code.

---

## How to Generate QR Codes

Run from the `server/` directory (`cd server`):

### 1. Single Mentor ID (Offline)
```powershell
npm run qr:generate -- --base-url https://register.example.edu --mentor T001
```

### 2. Multiple Mentor IDs (Offline)
```powershell
npm run qr:generate -- --base-url https://register.example.edu --mentor T001,T002,T003
```

### 3. From an IDs File (Offline, UTF-8, one ID per line, `#` comments allowed, max 500 IDs)
```powershell
npm run qr:generate -- --base-url https://register.example.edu --ids-file ./mentors.txt
```

### 4. Verified IDs or All Teachers from MongoDB Atlas
- Verify specific IDs exist in `users`:
  ```powershell
  npm run qr:generate -- --base-url https://register.example.edu --mentor T001,T002 --verify
  ```
- Generate for every verified teacher in `users`:
  ```powershell
  npm run qr:generate -- --base-url https://register.example.edu --all-teachers
  ```

Pass `--force` to overwrite existing files in the output folder, or `--out <dir>` to choose another folder inside the repository.

---

## Output Files (`qr-output/` at repo root, gitignored)

- `<id>.png` — `1024x1024` PNG, Error Correction Level `Q`, 4-module quiet zone, pure black on pure white.
- `<id>.svg` — Vector SVG version for crisp scaling.
- `print-sheet.html` — Self-contained printable A4 sheet (2 cards per row, inline SVGs, no scripts, no external requests).
- `manifest.json` — Generation timestamp, base URL, error correction level, and file/URL mapping.

---

## Printing Guidance

- Print each QR code at **at least 3 cm x 3 cm** (larger for classroom posters).
- Keep the **white quiet-zone margin** intact — never crop right up to the black squares.
- Always print **black on white** (avoid dark backgrounds or low-contrast colors).
- **Test with at least two different phones** (iOS and Android camera apps) before printing in bulk.

---

## Testing on a Phone Over Local Wi-Fi

1. Start the sandbox backend in Window 1:
   ```powershell
   cd server
   npm run dev:sandbox
   ```
2. Start the frontend in Window 2 exposed to your LAN:
   ```powershell
   npm run dev -- --host
   ```
3. Generate a local-testing QR code using your PC's LAN IP and the sandbox teacher ID `T001`:
   ```powershell
   cd server
   npm run qr:generate -- --base-url http://192.168.1.20:5173 --mentor T001 --force
   ```
   *(Replace `192.168.1.20` with your PC's local Wi-Fi IPv4 address.)*

---

## Changing the Site Address & Security Note

- **When the site URL changes:** Regenerate all QR codes with the new `--base-url` (old printed QR codes point to the old URL).
- **Plain URLs:** QR codes are plain URLs that anyone can copy or share. Adding signed or expiring QR tokens would require a separate future change to both the server and frontend, which this tool deliberately does not make.
