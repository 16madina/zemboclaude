import { boot } from './src/lib/boot';
import { installErrorReports } from './src/lib/errors';

installErrorReports();

// boot.ts (téléphone) ou boot.web.ts (navigateur) : charge l'app et l'enregistre
boot();
