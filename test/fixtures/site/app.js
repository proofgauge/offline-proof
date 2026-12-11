fetch('data.json').then(function(r){return r.json();}).then(function(d){document.getElementById('data').textContent = d.message;});
