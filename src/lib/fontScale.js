// =============================================================
// Rendszer-betűméret felső korlátja (FIX-66)
//
// A legnagyobb akadálymentességi betűméretnél (XXXL, ~3×) a fix magasságú
// kártyák, csempék és gombok szövege levágódott, egymásra csúszott. A
// fő képernyőkön a szöveg legfeljebb ennyiszeresére nő: a nagyítás így is
// érvényesül, de a felület használható marad.
// (React 19-ben a Text.defaultProps nem működik, ezért elemenként adjuk át.)
// =============================================================

export const FONT_SCALE_MAX = 1.3;
