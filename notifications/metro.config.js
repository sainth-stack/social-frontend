const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
if (!config.resolver.assetExts.includes('wasm')) config.resolver.assetExts.push('wasm');
const enhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) => {
	const handler = enhanceMiddleware ? enhanceMiddleware(middleware, server) : middleware;
	return (req, res, next) => {
		res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
		res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
		handler(req, res, next);
	};
};

module.exports = withNativeWind(config, { input: './src/global.css' });
