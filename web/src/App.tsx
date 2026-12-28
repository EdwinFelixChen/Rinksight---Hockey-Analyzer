import { Navigate, NavLink, Route, Routes, useMatch } from "react-router-dom";
import { GamePage } from "./pages/GamePage";
import { GamesPage } from "./pages/GamesPage";
import { TeamPage } from "./pages/TeamPage";

export function App() {
  const gameId = useMatch("/games/:id/*")?.params.id;
  return (
    <>
      <header className="top">
        <div className="wrap">
          <span className="logo">RinkSight</span>
          <nav aria-label="Main">
            <NavLink to="/" end className={gameId ? "active" : undefined}>
              Games
            </NavLink>
            <NavLink to="/team">Team</NavLink>
          </nav>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<GamesPage />} />
        <Route path="/team" element={<TeamPage />} />
        <Route path="/games/:id/:tab" element={<GamePage key={gameId} />} />
        <Route path="/games/:id/players/:playerId" element={<GamePage key={gameId} tab="players" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
