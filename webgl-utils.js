/*
 * WebGL Utils - browser compatibility helpers
 */
var WebGLUtils = function() {
    var setupWebGL = function(canvas, opt_attribs) {
        function showLink(str) {
            var container = canvas.parentNode;
            if (container) {
                container.innerHTML = makeFailHTML(str);
            }
        }
        if (!window.WebGLRenderingContext) {
            showLink("Your browser does not support WebGL.");
            return null;
        }
        var context = create3DContext(canvas, opt_attribs);
        if (!context) {
            showLink("WebGL is supported but could not be initialized.");
        }
        return context;
    };

    var create3DContext = function(canvas, opt_attribs) {
        var names = ["webgl", "experimental-webgl", "webkit-3d", "moz-webgl"];
        var ctx = null;
        for (var i = 0; i < names.length; ++i) {
            try {
                ctx = canvas.getContext(names[i], opt_attribs);
            } catch(e) {}
            if (ctx) break;
        }
        return ctx;
    };

    var makeFailHTML = function(msg) {
        return '<table style="background-color:#8CE;width:100%;height:100%;">' +
            '<tr><td align="center">' +
            '<div style="display:table-cell;vertical-align:middle;">' +
            '<div style="">' + msg + '</div></div></td></tr></table>';
    };

    return { create3DContext: create3DContext, setupWebGL: setupWebGL };
}();
