const path = require('path');
const { tests } = require('@iobroker/testing');

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
	// Temporary workaround (November 2026): the default "dev" js-controller is an 8.0.0 alpha that currently
	// breaks the test setup (iobroker.json is missing). Use the stable js-controller until this is fixed.
	// Remove this setting when the test run with "dev" works again.
	controllerVersion: 'latest',
});
