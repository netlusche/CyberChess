# ⬡ CYBER CHESS // TACTICAL ENGINE

A high-performance, immersive Chess simulation built with a Cyberpunk aesthetic. Featuring a Master-calibrated Stockfish tactical core, procedural audio, and a mobile-optimized Zen Mode.

![CyberChess Preview](board_area_coordinates_1775851792178.png)

## ⬡ FEATURES

### ♟️ TACTICAL CORE (STOCKFISH)
- **Master Level 20**: Unshackled tactical engine calibrated to Depth 20 for a Grandmaster challenge.
- **Graduated Difficulty**: 15+ levels of play, from beginner to professional.
- **UCI Telemetry**: Live engine search data visible in the developer console.
- **Robust Loading**: Advanced fetch-and-blob architecture to bypass browser security blocks.

### 🎧 SENSORY UX
- **Cyber-Audio Engine**: Procedural cyberpunk sound effects generated via Web Audio API (no external assets).
- **Zen Mode (Mobile)**: Focused board view for smaller screens with automatic centering and floating navigation controls.
- **Dynamic Theming**: Neon-Magenta (Pink) vs. Cyan (White) high-contrast board.

### 📱 RESPONSIVE DESIGN
- **Mobile First**: Optimized touch targets and board scaling.
- **Coordinate Precision**: Clean rank/file labels that adapt to board flipping.

## ⬡ GETTING STARTED

CyberChess is a static web application. For the best tactical engine performance, it should be run through a local web server (to satisfy browser security requirements for Web Workers).

### Quick Start (Desktop)
1. Open terminal in the project directory.
2. Run a local server:
   ```bash
   npx http-server .
   ```
3. Open the provided link in your browser.

### Mobile Play
- Simply open the application on your mobile device. 
- Click **NEW GAME** to automatically enter **ZEN MODE**.
- Use the floating **✕ EXIT** button to return to the dashboard.

## ⬡ CONTROLS
- **Left Panel**: Configure game mode (Human vs CPU / CPU vs CPU) and difficulty.
- **Center**: The tactical board. Click a piece to see legal moves.
- **Right Panel**: Full move history (SAN notation) and captured material tracking.
- **Audio Toggle**: Mute/Unmute sounds via the dashboard button.

## ⬡ LICENSE
This project is licensed under the **GNU General Public License v3**. See [LICENSE](LICENSE) for details.

---
*Stay focused. Execute the strategy.*
