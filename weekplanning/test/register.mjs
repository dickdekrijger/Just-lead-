// Laat Node .html-bestanden importeren als tekst, net zoals wrangler dat doet.
import { register } from 'node:module';
register('./html-loader.mjs', import.meta.url);
