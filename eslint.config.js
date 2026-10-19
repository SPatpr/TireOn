// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Az SDK 57-tel érkezett eslint-plugin-react-hooks (6+) a React Compilerhez
    // igazodó szabályokat hibaként kezeli. Ezek a meglévő, HELYESEN működő
    // mintákat jelölik (pl. a React Native hivatalos
    // `useRef(new Animated.Value()).current` mintáját, vagy a modalok
    // űrlap-visszaállítását useEffect-ben) – nem futásidejű hibák, hanem a
    // compiler optimalizálhatóságát érintik. Figyelmeztetésként láthatók
    // maradnak, így fokozatosan rendbe tehetők, de nem blokkolják a lintet.
    rules: {
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
    },
  },
]);
