import { registerRootComponent } from 'expo'
import App from './App'
import { seedPreviewStorage } from './src/dev/preview'

seedPreviewStorage() // no-op unless the dev web preview is open with ?preview=1

registerRootComponent(App)
