import './index.css';

if (new URLSearchParams(location.search).get('embedded') === '1') {
  void import('./embedded');
} else {
  void import('./standalone');
}
