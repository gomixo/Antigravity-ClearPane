export const pathKey = path => /^[a-z]:[\\/]/i.test(path) ? path.toLowerCase() : path;
