const path = require("node:path");

module.exports = {
	build: {
		rollupOptions: {
			input: {
				home: path.resolve(__dirname, "index.html"),
				resident: path.resolve(__dirname, "Index.html"),
			},
		},
	},
};
