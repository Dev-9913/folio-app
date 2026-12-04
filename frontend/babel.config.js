module.exports = function (api) {
  api.cache(true);

  // Start with your required development plugins
  const plugins = ['nativewind/babel'];

  // Automatically strip console.logs ONLY during production builds
  if (process.env.NODE_ENV === 'production') {
    plugins.push('transform-remove-console');
  }

  return {
    presets: [['babel-preset-expo', { unstable_transformImportMeta: true }]],
    plugins: plugins,
  };
};