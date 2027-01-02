-- Empties a TEST database. Never run this on the live one.
DELETE FROM match_points; DELETE FROM match_sets; DELETE FROM matches;
DELETE FROM tournament_slots; DELETE FROM tournament_teams; DELETE FROM tournament_players; DELETE FROM tournaments;
DELETE FROM photos; DELETE FROM players; DELETE FROM sessions; DELETE FROM members; DELETE FROM ladders; DELETE FROM users; DELETE FROM app;
