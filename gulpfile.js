let gulp = global.gulp = global.gulp || require('gulp');
let fs = global.fs = global.fs || require('fs');

// Task to hide the license banner in the base library files
gulp.task('hide-license', function (done) {
  try{
    if (require.resolve('@syncfusion/ej2-base/src/validate-lic.js')) {
                  let patternArray = ['it.validate(component)', 'licenseValidator.validate(component)'];
                  let pathArray = [
                require.resolve('@syncfusion/ej2-base/dist/ej2-base.umd.min.js'),
                require.resolve('@syncfusion/ej2-base/dist/es6/ej2-base.es5.js'),
                require.resolve('@syncfusion/ej2-base/dist/es6/ej2-base.es2015.js'),
                require.resolve('@syncfusion/ej2-base/src/validate-lic.js')
            ];
         for (let i in pathArray) { replaceStringInFile(pathArray[i], patternArray[i === '0' ? 0 : 1], 'true'); }
    }
  } catch (error) { if (error) console.log('Gulp task to hide license ', error); }
  done();
});
/**
 * Replace the first occurence of the pattern in the inputFile
 * @param {string} filePath - Input file path
 * @param {string} pattern - String pattern that to be replaced in inputFile
 * @param {string} replaceString - String that need to replace inputFile
 */
function replaceStringInFile(filePath, pattern, replaceString) {
  try {
    if (fs.existsSync(filePath)) { const data = fs.readFileSync(filePath, 'utf8');
      if (data && pattern && replaceString && data.includes(pattern)) {
        fs.writeFileSync(filePath, data.replace(pattern, replaceString), 'utf8');
      }
    }
  } catch (error) { if (error) console.log('replaceStringInFile function: ', error); }
}
exports.replaceStringInFile = replaceStringInFile;
