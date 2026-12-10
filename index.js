// Metro resolves the native bootstrap before Expo Router evaluates any routes.
require('./src/diagnostics/bootstrap');
require('expo-router/entry');
