// Standalone CLI rendering has no workspace preferences. Keep the same
// deterministic base + AMS output for existing projects and automation.
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import {createTypesetter} from "./mathjax.ts";
import {setTypesetter} from "./formulas.ts";

setTypesetter(createTypesetter(["ams"]));
