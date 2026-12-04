const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)

// On Android/iOS, redirect react-dom to react-native — @clerk/clerk-react
// imports react-dom internally, which doesn't exist in React Native.
// On web (used only for local UI previews) the real react-dom is required.
const defaultResolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'react-dom' && platform !== 'web') {
    return context.resolveRequest(context, 'react-native', platform)
  }
  return (defaultResolve ?? context.resolveRequest)(context, moduleName, platform)
}

module.exports = config
