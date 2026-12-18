import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';

const Plot = createPlotlyComponent(Plotly);

export default function PlotlyChart({ data, layout = {}, config = {}, style = { width: '100%', height: 340 } }) {
  const themedAxes = Object.fromEntries(Object.entries(layout).filter(([key]) => /^[xy]axis\d*$/.test(key)).map(([key, axis]) => [key, {
    gridcolor: '#e5edf7', linecolor: '#dce8f5', zerolinecolor: '#dce8f5', tickfont: { color: '#7892ac', size: 10 }, ...axis,
    ...(typeof axis.title === 'string' ? { title: { text: axis.title } } : {}),
  }]));
  return (
    <Plot
      className="helixa-plot"
      data={data}
      layout={{
        autosize: true,
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { family: "'Helvetica Neue', Arial, sans-serif", color: '#21334b', size: 11 },
        margin: { t: 28, r: 18, b: 48, l: 56 },
        ...layout,
        ...themedAxes,
      }}
      config={{
        responsive: true,
        displaylogo: false,
        modeBarButtonsToRemove: ['lasso2d', 'select2d'],
        ...config,
      }}
      useResizeHandler
      style={style}
    />
  );
}
