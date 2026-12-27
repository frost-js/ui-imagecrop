import { defineConfig } from 'vite';

const globals = {
    '@fr0st/query': 'fQuery',
    '@fr0st/ui': 'UI',
};

export default defineConfig(({ mode }) => {
    const isUmd = mode === 'umd';
    const filename = isUmd ? 'frost-ui-imagecrop' : 'frost-ui-imagecrop.esm';

    return {
        build: {
            emptyOutDir: !isUmd,
            lib: {
                entry: isUmd ? 'src/browser.js' : 'src/index.js',
                name: 'UI',
            },
            minify: false,
            rolldownOptions: {
                external: Object.keys(globals),
                output: [false, true].map((minify) => ({
                    entryFileNames: `${filename}${minify ? '.min' : ''}.js`,
                    format: isUmd ? 'umd' : 'es',
                    minify,
                    ...(isUmd && { extend: true, globals, name: 'UI' }),
                })),
            },
            sourcemap: true,
            target: 'baseline-widely-available',
        },
    };
});
