import { registerRootComponent } from 'expo';
import { LogBox } from 'react-native';

import App from './App';
import { registerWidgets } from './src/widgets/register';

LogBox.ignoreAllLogs(true);

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
// Home-screen widgets draw in the background through this handler (Android only).
registerWidgets();
